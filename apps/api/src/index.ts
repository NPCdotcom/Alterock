import { app, HttpRequest, HttpResponseInit, InvocationContext } from "@azure/functions";
import { MockBacklogAnswerReflector } from "@alterock/connectors";
import { BacklogWebhookSchema, HealthResponseSchema } from "@alterock/contracts";
import {
  acceptSourceEvent,
  backlogAllowSeedFromEnv,
  buildIntakeRuntimeConfigFromCatalog,
  createLabelAssignerFromEnv,
  createPipelineAwareDraftComposerFromEnv,
  ensureTenantProductCatalog,
  normalizeBacklogWebhook,
  resolveCatalogScope,
  resolveInquiryPipelineMode,
  type AnswerDraftComposer,
  type BacklogAnswerReflector,
  type IntakeRuntimeConfig,
  type TenantProductCatalogRepository,
} from "@alterock/domain";
import { resolveWebhookAuthorization } from "./backlog-webhook-auth.js";
import { requireAuthz } from "./require-authz.js";
import { resolveSwaPrincipalFromHeaders } from "./swa-principal.js";
import {
  createAnswerDraftRepository,
  createAnswerReflectionRepository,
  createAuditRepository,
  createCatalogRepository,
  createIntakeRepository,
  createKnowledgeDocumentRepository,
  createKnowledgeGenerationRepository,
  createTaxonomyRepository,
  type AnswerDraftStore,
  type AnswerReflectionStore,
  type AuditStore,
  type CatalogStore,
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
  handleGetCatalog,
  handleRegisterBacklogAllow,
  handleRegisterCredentialRef,
  handleRegisterProduct,
} from "./catalog-handler.js";
import {
  handleBindProductGitHubRepository,
  handleDiscoverGitHubOrgRepos,
  handleExportCatalogSnapshot,
  handleImportCatalogSnapshot,
} from "./wave2-catalog-handler.js";
import { createGitHubOrgListerFromEnv } from "@alterock/connectors";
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

let catalogRepositoryPromise: Promise<CatalogStore> | undefined;

async function getCatalogRepository(): Promise<CatalogStore> {
  if (!catalogRepositoryPromise) {
    catalogRepositoryPromise = createCatalogRepository().then((created) => {
      console.log(`catalog repository mode=${created.mode}`);
      return created.repository;
    });
  }
  return catalogRepositoryPromise;
}

const catalogReady = (async () => {
  const catalogRepository = await getCatalogRepository();
  const ensured = await ensureTenantProductCatalog({
    repository: catalogRepository,
    backlogProjectAllows: backlogAllowSeedFromEnv(process.env),
  });
  const requestedTenantId = process.env.TENANT_ID ?? "alterbooth";
  const scope = await resolveCatalogScope({
    repository: catalogRepository,
    tenantId: requestedTenantId,
  });
  if (scope.kind === "rejected") {
    throw new Error(`TENANT_ID not in catalog: ${scope.reason}`);
  }
  return {
    catalog: ensured.catalog,
    repository: catalogRepository,
    tenantId: scope.scope.tenantId,
  };
})();

const vectorSearchEnabled = process.env.ENABLE_VECTOR_SEARCH === "true";
const webhookSecret = process.env.BACKLOG_WEBHOOK_SECRET ?? "dev-secret";
const defaultServiceActor =
  process.env.ALTEROCK_OPERATOR_ACTOR?.trim() || "service:alterock-operator";
const inquiryPipeline = resolveInquiryPipelineMode(process.env.INQUIRY_PIPELINE);

let taxonomyReadyPromise:
  | Promise<Awaited<ReturnType<typeof createTaxonomyRepository>>>
  | undefined;
async function getTaxonomyReady() {
  if (!taxonomyReadyPromise) {
    taxonomyReadyPromise = createTaxonomyRepository().then((created) => {
      console.log(`taxonomy repository mode=${created.mode}`);
      return created;
    });
  }
  return taxonomyReadyPromise;
}

let answerDraftComposerPromise: Promise<AnswerDraftComposer> | undefined;
async function getAnswerDraftComposer(): Promise<AnswerDraftComposer> {
  if (!answerDraftComposerPromise) {
    answerDraftComposerPromise = (async () => {
      const taxonomy = await getTaxonomyReady();
      const assigner = createLabelAssignerFromEnv(process.env, {
        repository: taxonomy.repository,
      });
      const composer = createPipelineAwareDraftComposerFromEnv(process.env, {
        taxonomy: taxonomy.repository,
        assigner,
      });
      console.log(
        `answer draft composer mode=${composer.mode} pipeline=${inquiryPipeline}`,
      );
      return composer;
    })();
  }
  return answerDraftComposerPromise;
}

async function getIntakeConfig(): Promise<IntakeRuntimeConfig> {
  const ready = await catalogReady;
  const built = await buildIntakeRuntimeConfigFromCatalog({
    repository: ready.repository,
    tenantId: ready.tenantId,
    webhookSecret,
    companyGithubFallback:
      process.env.GITHUB_DEFAULT_REPOSITORY ?? "NPCdotcom/Alterock",
  });
  if (built.kind === "rejected") {
    throw new Error(`intake routing from catalog failed: ${built.reason}`);
  }
  return built.config;
}

async function getDefaultTenantId(): Promise<string> {
  return (await catalogReady).tenantId;
}

async function resolveCatalogRepo(): Promise<TenantProductCatalogRepository> {
  return (await catalogReady).repository;
}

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
      tenantId: await getDefaultTenantId(),
      vectorSearchEnabled,
    });
    return { status: 200, jsonBody: body };
  },
});

/** Auth probe for SWA→BYO principal passthrough (no secrets; roles/ids only). */
app.http("authWhoami", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "auth/whoami",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const msHeaders: Record<string, boolean> = {};
    for (const [key] of request.headers) {
      if (key.toLowerCase().startsWith("x-ms-") || key.toLowerCase() === "authorization") {
        msHeaders[key.toLowerCase()] = true;
      }
    }
    const principal = resolveSwaPrincipalFromHeaders(request.headers);
    return {
      status: 200,
      jsonBody: {
        authzMode: process.env.ALTEROCK_AUTHZ_MODE ?? null,
        msHeaders,
        principal,
      },
    };
  },
});

app.http("getCatalog", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "catalog",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const result = await handleGetCatalog(
      {
        catalog: await resolveCatalogRepo(),
        defaultTenantId: await getDefaultTenantId(),
        defaultServiceActor,
      },
      { tenantId: request.query.get("tenantId") ?? undefined },
    );
    context.log("get catalog", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("registerProduct", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "catalog/products",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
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
    const result = await handleRegisterProduct(
      {
        catalog: await resolveCatalogRepo(),
        defaultTenantId: await getDefaultTenantId(),
        defaultServiceActor,
      },
      json,
    );
    context.log("register product", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("discoverGitHubOrgRepos", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "catalog/github/repos",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleDiscoverGitHubOrgRepos(
      {
        catalog: await resolveCatalogRepo(),
        defaultTenantId: await getDefaultTenantId(),
        defaultServiceActor,
        githubLister: createGitHubOrgListerFromEnv(process.env),
      },
      {
        org: request.query.get("org") ?? undefined,
        q: request.query.get("q") ?? undefined,
        limit: request.query.get("limit") ?? undefined,
      },
    );
    context.log("discover github org repos", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("bindProductGitHubRepository", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "catalog/products/github-bind",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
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
    const result = await handleBindProductGitHubRepository(
      {
        catalog: await resolveCatalogRepo(),
        defaultTenantId: await getDefaultTenantId(),
        defaultServiceActor,
        githubLister: null,
      },
      json,
    );
    context.log("bind product github repository", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("exportCatalogSnapshot", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "catalog/snapshot",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleExportCatalogSnapshot(
      {
        catalog: await resolveCatalogRepo(),
        defaultTenantId: await getDefaultTenantId(),
        defaultServiceActor,
        githubLister: null,
      },
      { tenantId: request.query.get("tenantId") ?? undefined },
    );
    context.log("export catalog snapshot", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("importCatalogSnapshot", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "catalog/snapshot",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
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
    const result = await handleImportCatalogSnapshot(
      {
        catalog: await resolveCatalogRepo(),
        defaultTenantId: await getDefaultTenantId(),
        defaultServiceActor,
        githubLister: null,
      },
      json,
    );
    context.log("import catalog snapshot", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("registerBacklogAllow", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "catalog/backlog-allows",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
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
    const result = await handleRegisterBacklogAllow(
      {
        catalog: await resolveCatalogRepo(),
        defaultTenantId: await getDefaultTenantId(),
        defaultServiceActor,
      },
      json,
    );
    context.log("register backlog allow", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("registerCredentialRef", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "catalog/credential-refs",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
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
    const result = await handleRegisterCredentialRef(
      {
        catalog: await resolveCatalogRepo(),
        defaultTenantId: await getDefaultTenantId(),
        defaultServiceActor,
      },
      json,
    );
    context.log("register credential ref", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("backlogWebhook", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "webhooks/backlog",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const rawBody = await request.text();
    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      return {
        status: 400,
        jsonBody: { error: "invalid_input", category: "invalid_input", message: "body must be JSON" },
      };
    }

    const intakeConfig = await getIntakeConfig();
    const allowQuerySecret =
      (process.env.BACKLOG_WEBHOOK_ALLOW_QUERY_SECRET ?? "true")
        .trim()
        .toLowerCase() !== "false";
    const auth = resolveWebhookAuthorization({
      rawBody,
      configuredSecret: intakeConfig.webhookSecret,
      signatureHeader: request.headers.get("x-backlog-signature"),
      plainSecretHeader:
        request.headers.get("x-alterock-webhook-secret") ??
        request.headers.get("x-backlog-webhook-secret"),
      querySecret:
        request.query.get("secret") ?? request.query.get("token") ?? null,
      allowQuerySecret,
    });
    if (!auth.ok) {
      return {
        status: 401,
        jsonBody: {
          error: "unauthorized_source",
          category: "unauthorized_source",
          message: auth.message,
        },
      };
    }

    const normalized = normalizeBacklogWebhook(json, {
      defaultSpaceKey: process.env.BACKLOG_SPACE_KEY ?? "ALTER",
    });
    if (normalized.kind === "ignored") {
      context.log("backlog webhook ignored", { reason: normalized.reason });
      return { status: 202, jsonBody: { status: "ignored", reason: normalized.reason } };
    }
    if (normalized.kind === "invalid") {
      return {
        status: 400,
        jsonBody: {
          error: "invalid_input",
          category: "invalid_input",
          message: normalized.message,
        },
      };
    }

    const parsed = BacklogWebhookSchema.safeParse(normalized.raw);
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
      // Auth already verified (HMAC or plain header); pass configured secret into domain gate.
      providedSecret: intakeConfig.webhookSecret,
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
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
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
    const authz = requireAuthz(request, "authenticated");
    if (authz.denied) {
      return authz.denied;
    }
    const [inquiries, defaultTenantId] = await Promise.all([
      getIntakeRepository(),
      getDefaultTenantId(),
    ]);
    const result = await handleListOperationsInquiries(
      { inquiries, defaultTenantId },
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
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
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
    const [inquiries, audits, defaultTenantId] = await Promise.all([
      getIntakeRepository(),
      getAuditRepository(),
      getDefaultTenantId(),
    ]);
    const result = await handleRetryPoisonJob(jobId, json, {
      inquiries,
      audits,
      defaultTenantId,
      defaultServiceActor,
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
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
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
    const [inquiries, audits, defaultTenantId] = await Promise.all([
      getIntakeRepository(),
      getAuditRepository(),
      getDefaultTenantId(),
    ]);
    const result = await handleCancelPoisonJob(jobId, json, {
      inquiries,
      audits,
      defaultTenantId,
      defaultServiceActor,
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
    const [documents, generations, defaultTenantId] = await Promise.all([
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
      getDefaultTenantId(),
    ]);
    const result = await handleIndexKnowledgeDocument(json, {
      documents,
      generations,
      defaultTenantId,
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
    const [documents, generations, defaultTenantId] = await Promise.all([
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
      getDefaultTenantId(),
    ]);
    const result = await handleSearchByLabels(json, {
      documents,
      generations,
      defaultTenantId,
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
    const [documents, generations, inquiries, defaultTenantId] = await Promise.all([
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
      getIntakeRepository(),
      getDefaultTenantId(),
    ]);
    const result = await handleSearchForInquiry(inquiryId ?? "", {
      documents,
      generations,
      inquiries,
      defaultTenantId,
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
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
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
      composer: await getAnswerDraftComposer(),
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
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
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
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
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
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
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
    const authz = requireAuthz(request, "approver");
    if (authz.denied) {
      return authz.denied;
    }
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
