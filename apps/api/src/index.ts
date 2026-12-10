import { app, HttpRequest, HttpResponseInit, InvocationContext } from "@azure/functions";
import { MockBacklogAnswerReflector } from "@alterock/connectors";
import { BacklogWebhookSchema, HealthResponseSchema } from "@alterock/contracts";
import {
  acceptSourceEvent,
  type BacklogAnswerReflector,
  type IntakeRuntimeConfig,
} from "@alterock/domain";
import {
  createAnswerDraftRepository,
  createAnswerReflectionRepository,
  createAuditRepository,
  createIntakeRepository,
  createKnowledgeDocumentRepository,
  createKnowledgeGenerationRepository,
  type AnswerDraftStore,
  type AnswerReflectionStore,
  type AuditStore,
  type IntakeStore,
  type KnowledgeDocumentStore,
  type KnowledgeGenerationStore,
} from "@alterock/persistence";
import { handleListAuditForInquiry } from "./audit-handler.js";
import {
  handleDecideAnswerDraftReview,
  handleEditAnswerDraft,
  handleGenerateAnswerDraft,
  handleGetLatestAnswerDraft,
  handleSubmitAnswerDraft,
} from "./answer-draft-handler.js";
import {
  handleCancelPoisonJob,
  handleListOperationsInquiries,
  handleRetryPoisonJob,
} from "./operations-handler.js";
import {
  handleGetLatestAnswerReflection,
  handleReflectAnswerDraft,
} from "./answer-reflection-handler.js";
import {
  handleConfirmInquiryLabels,
  handleGetInquiryLabels,
} from "./confirm-labels-handler.js";
import {
  handleIndexKnowledgeDocument,
  handleSearchByLabels,
  handleSearchForInquiry,
} from "./retrieval-handler.js";

const tenantId = process.env.TENANT_ID ?? "alterbooth";
const vectorSearchEnabled = process.env.ENABLE_VECTOR_SEARCH === "true";
const webhookSecret = process.env.BACKLOG_WEBHOOK_SECRET ?? "dev-secret";
const companyGithubRepository =
  process.env.GITHUB_DEFAULT_REPOSITORY ?? "NPCdotcom/Alterock";

const intakeConfig: IntakeRuntimeConfig = {
  tenantId,
  webhookSecret,
  companyGithubDefault: {
    provider: "github",
    repository: companyGithubRepository,
  },
  allowlist: [
    {
      spaceKey: process.env.BACKLOG_SPACE_KEY ?? "ALTER",
      projectKey: process.env.BACKLOG_PROJECT_KEY ?? "SUPPORT",
      productIds: [],
    },
  ],
};

let intakeRepositoryPromise: Promise<IntakeStore> | undefined;
let knowledgeRepositoryPromise: Promise<KnowledgeDocumentStore> | undefined;
let knowledgeGenerationRepositoryPromise: Promise<KnowledgeGenerationStore> | undefined;
let auditRepositoryPromise: Promise<AuditStore> | undefined;
let answerDraftRepositoryPromise: Promise<AnswerDraftStore> | undefined;
let answerReflectionRepositoryPromise: Promise<AnswerReflectionStore> | undefined;
let backlogAnswerReflector: BacklogAnswerReflector | undefined;

async function getIntakeRepository(): Promise<IntakeStore> {
  if (!intakeRepositoryPromise) {
    intakeRepositoryPromise = createIntakeRepository().then((created) => {
      console.log(`intake repository mode=${created.mode}`);
      return created.repository;
    });
  }
  return intakeRepositoryPromise;
}

async function getKnowledgeDocumentRepository(): Promise<KnowledgeDocumentStore> {
  if (!knowledgeRepositoryPromise) {
    knowledgeRepositoryPromise = createKnowledgeDocumentRepository().then(
      (created) => {
        console.log(`knowledge document repository mode=${created.mode}`);
        return created.repository;
      },
    );
  }
  return knowledgeRepositoryPromise;
}

async function getKnowledgeGenerationRepository(): Promise<KnowledgeGenerationStore> {
  if (!knowledgeGenerationRepositoryPromise) {
    knowledgeGenerationRepositoryPromise = createKnowledgeGenerationRepository().then(
      (created) => {
        console.log(`knowledge generation repository mode=${created.mode}`);
        return created.repository;
      },
    );
  }
  return knowledgeGenerationRepositoryPromise;
}

async function getAuditRepository(): Promise<AuditStore> {
  if (!auditRepositoryPromise) {
    auditRepositoryPromise = createAuditRepository().then((created) => {
      console.log(`audit repository mode=${created.mode}`);
      return created.repository;
    });
  }
  return auditRepositoryPromise;
}

async function getAnswerDraftRepository(): Promise<AnswerDraftStore> {
  if (!answerDraftRepositoryPromise) {
    answerDraftRepositoryPromise = createAnswerDraftRepository().then(
      (created) => {
        console.log(`answer draft repository mode=${created.mode}`);
        return created.repository;
      },
    );
  }
  return answerDraftRepositoryPromise;
}

async function getAnswerReflectionRepository(): Promise<AnswerReflectionStore> {
  if (!answerReflectionRepositoryPromise) {
    answerReflectionRepositoryPromise = createAnswerReflectionRepository().then(
      (created) => {
        console.log(`answer reflection repository mode=${created.mode}`);
        return created.repository;
      },
    );
  }
  return answerReflectionRepositoryPromise;
}

function getBacklogAnswerReflector(): BacklogAnswerReflector {
  if (!backlogAnswerReflector) {
    backlogAnswerReflector = new MockBacklogAnswerReflector();
    console.log("backlog answer reflector mode=mock");
  }
  return backlogAnswerReflector;
}

app.http("health", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "health",
  handler: async (): Promise<HttpResponseInit> => {
    const body = HealthResponseSchema.parse({
      ok: true,
      service: "alterock-api",
      tenantId,
      vectorSearchEnabled,
    });
    return { status: 200, jsonBody: body };
  },
});

app.http("backlogWebhook", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "webhooks/backlog",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const providedSecret =
      request.headers.get("x-alterock-webhook-secret") ??
      request.headers.get("x-backlog-webhook-secret") ??
      undefined;

    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return {
        status: 400,
        jsonBody: { error: "invalid_input", category: "invalid_input", message: "body must be JSON" },
      };
    }

    const parsed = BacklogWebhookSchema.safeParse(json);
    if (!parsed.success) {
      return {
        status: 400,
        jsonBody: {
          error: "invalid_input",
          category: "invalid_input",
          message: "spaceKey, projectKey, issueKey, and title are required",
          details: parsed.error.flatten(),
        },
      };
    }

    const repository = await getIntakeRepository();
    const receipt = await acceptSourceEvent({
      raw: parsed.data,
      providedSecret,
      config: intakeConfig,
      repository,
    });

    if (receipt.kind === "rejected" || receipt.kind === "unavailable") {
      context.log(`intake rejected/unavailable status=${receipt.httpStatus} category=${receipt.category}`);
      return {
        status: receipt.httpStatus,
        jsonBody: {
          error: receipt.category,
          category: receipt.category,
          message: receipt.message,
        },
      };
    }

    context.log(
      `intake ${receipt.status} receipt=${receipt.receiptId} key=${receipt.sourceEventKey}`,
    );

    return {
      status: 202,
      jsonBody: {
        receiptId: receipt.receiptId,
        correlationId: receipt.correlationId,
        status: receipt.status,
        productIds: receipt.productIds,
        shareScope: receipt.shareScope,
        githubTarget: receipt.githubTarget,
      },
    };
  },
});

app.http("getInquiryLabels", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "inquiries/{inquiryId}",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const inquiryId = request.params.inquiryId;
    if (!inquiryId) {
      return {
        status: 400,
        jsonBody: {
          error: "invalid_input",
          category: "invalid_input",
          message: "inquiryId is required",
        },
      };
    }
    const repository = await getIntakeRepository();
    const result = await handleGetInquiryLabels(inquiryId, { repository });
    context.log("get inquiry labels", { inquiryId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("confirmInquiryLabels", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "inquiries/{inquiryId}/labels/confirm",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const inquiryId = request.params.inquiryId;
    if (!inquiryId) {
      return {
        status: 400,
        jsonBody: {
          error: "invalid_input",
          category: "invalid_input",
          message: "inquiryId is required",
        },
      };
    }

    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return {
        status: 400,
        jsonBody: {
          error: "invalid_input",
          category: "invalid_input",
          message: "body must be JSON",
        },
      };
    }

    const [repository, audits] = await Promise.all([
      getIntakeRepository(),
      getAuditRepository(),
    ]);
    const result = await handleConfirmInquiryLabels(inquiryId, json, {
      repository,
      audits,
    });
    context.log("confirm inquiry labels", {
      inquiryId,
      status: result.status,
    });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("listInquiryAudit", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "inquiries/{inquiryId}/audit",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const inquiryId = request.params.inquiryId ?? "";
    const [audits, inquiries] = await Promise.all([
      getAuditRepository(),
      getIntakeRepository(),
    ]);
    const result = await handleListAuditForInquiry(inquiryId, {
      audits,
      inquiries,
    }, {
      productId: request.query.get("productId") ?? undefined,
    });
    context.log("list inquiry audit", { inquiryId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("listOperationsInquiries", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "operations/inquiries",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const inquiries = await getIntakeRepository();
    const result = await handleListOperationsInquiries(
      { inquiries, defaultTenantId: tenantId },
      {
        productId: request.query.get("productId") ?? undefined,
        focus: request.query.get("focus") ?? undefined,
        tenantId: request.query.get("tenantId") ?? undefined,
      },
    );
    context.log("list operations inquiries", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("retryPoisonJob", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "operations/jobs/{jobId}/retry",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const jobId = request.params.jobId ?? "";
    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return {
        status: 400,
        jsonBody: {
          error: "invalid_input",
          category: "invalid_input",
          message: "body must be JSON",
        },
      };
    }
    const [inquiries, audits] = await Promise.all([
      getIntakeRepository(),
      getAuditRepository(),
    ]);
    const result = await handleRetryPoisonJob(jobId, json, {
      inquiries,
      audits,
      defaultTenantId: tenantId,
    });
    context.log("retry poison job", { jobId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("cancelPoisonJob", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "operations/jobs/{jobId}/cancel",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const jobId = request.params.jobId ?? "";
    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return {
        status: 400,
        jsonBody: {
          error: "invalid_input",
          category: "invalid_input",
          message: "body must be JSON",
        },
      };
    }
    const [inquiries, audits] = await Promise.all([
      getIntakeRepository(),
      getAuditRepository(),
    ]);
    const result = await handleCancelPoisonJob(jobId, json, {
      inquiries,
      audits,
      defaultTenantId: tenantId,
    });
    context.log("cancel poison job", { jobId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("indexKnowledgeDocument", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "knowledge/documents",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return {
        status: 400,
        jsonBody: {
          error: "invalid_input",
          category: "invalid_input",
          message: "body must be JSON",
        },
      };
    }
    const [documents, generations] = await Promise.all([
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
    ]);
    const result = await handleIndexKnowledgeDocument(json, {
      documents,
      generations,
      defaultTenantId: tenantId,
    });
    context.log("index knowledge document", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("searchKnowledgeByLabels", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "knowledge/search",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return {
        status: 400,
        jsonBody: {
          error: "invalid_input",
          category: "invalid_input",
          message: "body must be JSON",
        },
      };
    }
    const [documents, generations] = await Promise.all([
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
    ]);
    const result = await handleSearchByLabels(json, {
      documents,
      generations,
      defaultTenantId: tenantId,
    });
    context.log("search knowledge by labels", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("searchKnowledgeForInquiry", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "inquiries/{inquiryId}/knowledge/search",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const inquiryId = request.params.inquiryId;
    const [documents, generations, inquiries] = await Promise.all([
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
      getIntakeRepository(),
    ]);
    const result = await handleSearchForInquiry(inquiryId ?? "", {
      documents,
      generations,
      inquiries,
      defaultTenantId: tenantId,
    }, {
      homeId: request.query.get("homeId") ?? undefined,
      limit: request.query.get("limit") ?? undefined,
    });
    context.log("search knowledge for inquiry", {
      inquiryId,
      status: result.status,
    });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("generateAnswerDraft", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "inquiries/{inquiryId}/answer-drafts/generate",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const inquiryId = request.params.inquiryId ?? "";
    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return {
        status: 400,
        jsonBody: {
          error: "invalid_input",
          category: "invalid_input",
          message: "body must be JSON",
        },
      };
    }
    const [drafts, inquiries, documents, generations] = await Promise.all([
      getAnswerDraftRepository(),
      getIntakeRepository(),
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
    ]);
    const result = await handleGenerateAnswerDraft(inquiryId, json, {
      drafts,
      inquiries,
      documents,
      generations,
    });
    context.log("generate answer draft", { inquiryId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("getLatestAnswerDraft", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "inquiries/{inquiryId}/answer-drafts/latest",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const inquiryId = request.params.inquiryId ?? "";
    const [drafts, inquiries, documents, generations] = await Promise.all([
      getAnswerDraftRepository(),
      getIntakeRepository(),
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
    ]);
    const result = await handleGetLatestAnswerDraft(inquiryId, {
      drafts,
      inquiries,
      documents,
      generations,
    });
    context.log("get latest answer draft", { inquiryId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("editAnswerDraft", {
  methods: ["PATCH"],
  authLevel: "anonymous",
  route: "answer-drafts/{draftId}",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const draftId = request.params.draftId ?? "";
    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return {
        status: 400,
        jsonBody: {
          error: "invalid_input",
          category: "invalid_input",
          message: "body must be JSON",
        },
      };
    }
    const [drafts, inquiries, documents, generations] = await Promise.all([
      getAnswerDraftRepository(),
      getIntakeRepository(),
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
    ]);
    const result = await handleEditAnswerDraft(draftId, json, {
      drafts,
      inquiries,
      documents,
      generations,
    });
    context.log("edit answer draft", { draftId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("submitAnswerDraft", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "answer-drafts/{draftId}/submit",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const draftId = request.params.draftId ?? "";
    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return {
        status: 400,
        jsonBody: {
          error: "invalid_input",
          category: "invalid_input",
          message: "body must be JSON",
        },
      };
    }
    const [drafts, inquiries, documents, generations] = await Promise.all([
      getAnswerDraftRepository(),
      getIntakeRepository(),
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
    ]);
    const result = await handleSubmitAnswerDraft(draftId, json, {
      drafts,
      inquiries,
      documents,
      generations,
    });
    context.log("submit answer draft", { draftId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("reviewAnswerDraft", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "answer-drafts/{draftId}/review",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const draftId = request.params.draftId ?? "";
    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return {
        status: 400,
        jsonBody: {
          error: "invalid_input",
          category: "invalid_input",
          message: "body must be JSON",
        },
      };
    }
    const [drafts, inquiries, documents, generations, audits] = await Promise.all([
      getAnswerDraftRepository(),
      getIntakeRepository(),
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
      getAuditRepository(),
    ]);
    const result = await handleDecideAnswerDraftReview(draftId, json, {
      drafts,
      inquiries,
      documents,
      generations,
      audits,
    });
    context.log("review answer draft", { draftId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("reflectAnswerDraft", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "answer-drafts/{draftId}/reflect",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const draftId = request.params.draftId ?? "";
    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return {
        status: 400,
        jsonBody: {
          error: "invalid_input",
          category: "invalid_input",
          message: "body must be JSON",
        },
      };
    }
    const [drafts, inquiries, reflections, audits] = await Promise.all([
      getAnswerDraftRepository(),
      getIntakeRepository(),
      getAnswerReflectionRepository(),
      getAuditRepository(),
    ]);
    const result = await handleReflectAnswerDraft(draftId, json, {
      drafts,
      inquiries,
      reflections,
      backlog: getBacklogAnswerReflector(),
      audits,
    });
    context.log("reflect answer draft", { draftId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("getLatestAnswerReflection", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "answer-drafts/{draftId}/reflection",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const draftId = request.params.draftId ?? "";
    const [drafts, inquiries, reflections] = await Promise.all([
      getAnswerDraftRepository(),
      getIntakeRepository(),
      getAnswerReflectionRepository(),
    ]);
    const result = await handleGetLatestAnswerReflection(draftId, {
      drafts,
      inquiries,
      reflections,
      backlog: getBacklogAnswerReflector(),
    });
    context.log("get latest answer reflection", { draftId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

if (process.env.ALTEROCK_API_STANDALONE === "1") {
  console.log("Alterock API handlers registered. Use Azure Functions Core Tools for HTTP host.");
}
