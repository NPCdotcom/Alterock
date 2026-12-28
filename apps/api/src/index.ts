import { app, HttpRequest, HttpResponseInit, InvocationContext } from "@azure/functions";
import { MockBacklogAnswerReflector } from "@alterock/connectors";
import { BacklogWebhookSchema, HealthResponseSchema } from "@alterock/contracts";
import {
  productSourceOf,
  acceptSourceEvent,
  backlogAllowSeedFromEnv,
  buildIntakeRuntimeConfigFromCatalog,
  createLabelAssignerFromEnv,
  createPipelineAwareDraftComposerFromEnv,
  azureOpenAIConfigFromEnv,
  listAdoptedLessons,
  ensureTenantProductCatalog,
  normalizeBacklogWebhook,
  resolveCatalogScope,
  resolveInquiryPipelineMode,
  type AnswerDraftComposer,
  type LessonRepository,
  type BacklogAnswerReflector,
  type IntakeRuntimeConfig,
  type TenantProductCatalogRepository,
  type SourceOf,
} from "@alterock/domain";
import { resolveWebhookAuthorization } from "./backlog-webhook-auth.js";
import { rememberSuccess } from "./remember-success.js";
import { requireAuthz, withSignedInActor } from "./require-authz.js";
import {
  isPlatformAuthEnforced,
  resolveSwaPrincipalFromHeaders,
} from "./swa-principal.js";
import {
  closeSharedPools,
  createAnswerDraftRepository,
  createLessonRepository,
  createAnswerReflectionRepository,
  createAuditRepository,
  createCatalogRepository,
  createIntakeRepository,
  createKnowledgeDocumentRepository,
  createKnowledgeGenerationRepository,
  createLabelDocumentRepository,
  createLabelSuggestionRepository,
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
  handleAddLesson,
  handleDecideLesson,
  handleExportLessons,
  handleImportLessons,
  handleLessonTrial,
  handleListLessons,
  handleListProductTools,
  handleOperationSummary,
  handleProposeLessons,
  handleRecordLessonTest,
} from "./lesson-handler.js";
import {
  handleAddReviewComment,
  handleDecideAnswerDraftReview,
  handleEditAnswerDraft,
  handleGenerateAnswerDraft,
  handleGetLatestAnswerDraft,
  handleListDraftHistory,
  handleListReviewComments,
  handleReopenAnswerDraft,
  handlePromoteApprovedAnswerToKnowledge,
  handleSubmitAnswerDraft,
  requiredRoleForReview,
} from "./answer-draft-handler.js";
import {
  handleActivateKnowledgeGeneration,
  handleAlignKnowledgeGenerationLabels,
  handleCreateKnowledgeGenerationSuccessor,
  handleAddTaxonomyLabel,
  handleDeprecateTaxonomyLabel,
  handleGetTaxonomy,
  handleListKnowledgeGenerations,
  handleMergeTaxonomyLabels,
  handleReindexKnowledgeGeneration,
  handleRollbackKnowledgeGeneration,
} from "./knowledge-maintenance-handler.js";
import {
  handleApplyTaxonomyProposal,
  handleClassifyUnlabeled,
  handleDismissTaxonomyProposal,
  handleGetTaxonomyProposal,
  handleImportInquiries,
  handleRequestTaxonomyProposal,
  type TaxonomyProposalDeps,
} from "./taxonomy-proposal-handler.js";
import {
  handleConfirmLabelDocument,
  handleDeleteReceivedMaterial,
  handleDismissLabelDocument,
  handleSaveReceivedMaterial,
  handleGetLabelDocuments,
  handlePublishLabelDocument,
  handleRequestLabelDocument,
  handleUndoLabelDocument,
  type LabelDocumentHandlerDeps,
} from "./label-document-handler.js";
import {
  handleGetCatalog,
  handleRegisterBacklogAllow,
  handleRegisterCredentialRef,
  handleRegisterProduct,
} from "./catalog-handler.js";
import {
  handleDeleteWithdrawnText,
  handleGetSourceAccess,
  handleSetSourceAccess,
} from "./source-access-handler.js";
import {
  handleBindProductGitHubRepository,
  handleDiscoverGitHubOrgRepos,
  handleExportCatalogSnapshot,
  handleImportCatalogSnapshot,
} from "./wave2-catalog-handler.js";
import {
  createGitHubOrgListerFromEnv,
  createReferenceReader,
  createProductSourceReaderFromEnv,
  referenceHostsFromEnv,
} from "@alterock/connectors";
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
  handleReclassifyInquiry,
} from "./confirm-labels-handler.js";
import { handleLabelSuggestionSummary } from "./label-suggestion-handler.js";
import {
  handleDeleteRegisteredDocument,
  handleIndexKnowledgeDocument,
  handleListAnswerGaps,
  handleListRegisteredDocuments,
  handleRegisterReference,
  handleSearchByLabels,
  handleSearchForInquiry,
} from "./retrieval-handler.js";

app.hook.appTerminate(closeSharedPools);

type BacklogReplyConnector = BacklogAnswerReflector & { mode: "mock" | "live" };


const getCatalogRepository = rememberSuccess<CatalogStore>(() =>
  createCatalogRepository().then((created) => {
    console.log(`catalog repository mode=${created.mode}`);
    return created.repository;
  }),
);

const getCatalogReady = rememberSuccess(async () => {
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
});
// Started early so the first request waits less. Requests try again if it fails.
getCatalogReady().catch((error: unknown) => {
  console.error("catalog is not ready", error);
});

const vectorSearchEnabled = process.env.ENABLE_VECTOR_SEARCH === "true";
const webhookSecret = process.env.BACKLOG_WEBHOOK_SECRET ?? "dev-secret";
const defaultServiceActor =
  process.env.ALTEROCK_OPERATOR_ACTOR?.trim() || "service:alterock-operator";
const inquiryPipeline = resolveInquiryPipelineMode(process.env.INQUIRY_PIPELINE);

const getTaxonomyReady = rememberSuccess(() =>
  createTaxonomyRepository().then((created) => {
    console.log(`taxonomy repository mode=${created.mode}`);
    return created;
  }),
);

const getAnswerDraftComposer = rememberSuccess<AnswerDraftComposer>(async () => {
    const [taxonomy, documents, generations] = await Promise.all([
      getTaxonomyReady(),
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
    ]);
    const assigner = createLabelAssignerFromEnv(process.env, {
      repository: taxonomy.repository,
      documents,
      generations,
    });
    const composer = createPipelineAwareDraftComposerFromEnv(process.env, {
      taxonomy: taxonomy.repository,
      assigner,
    });
    console.log(
      `answer draft composer mode=${composer.mode} pipeline=${inquiryPipeline}`,
    );
    return composer;
  });

async function getIntakeConfig(): Promise<IntakeRuntimeConfig> {
  const ready = await getCatalogReady();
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
  return (await getCatalogReady()).tenantId;
}

async function resolveCatalogRepo(): Promise<TenantProductCatalogRepository> {
  return (await getCatalogReady()).repository;
}

let backlogAnswerReflector: BacklogReplyConnector | undefined;

const getIntakeRepository = rememberSuccess<IntakeStore>(() =>
  createIntakeRepository().then((created) => {
    console.log(`intake repository mode=${created.mode}`);
    return created.repository;
  }),
);

const getKnowledgeDocumentRepository = rememberSuccess<KnowledgeDocumentStore>(() =>
  createKnowledgeDocumentRepository().then(
    (created) => {
      console.log(`knowledge document repository mode=${created.mode}`);
      return created.repository;
    },
  ),
);

const getKnowledgeGenerationRepository = rememberSuccess<KnowledgeGenerationStore>(() =>
  createKnowledgeGenerationRepository().then(
    (created) => {
      console.log(`knowledge generation repository mode=${created.mode}`);
      return created.repository;
    },
  ),
);

async function getTaxonomyRepository() {
  return (await getTaxonomyReady()).repository;
}

const getAuditRepository = rememberSuccess<AuditStore>(() =>
  createAuditRepository().then((created) => {
    console.log(`audit repository mode=${created.mode}`);
    return created.repository;
  }),
);

const getLessonRepository = rememberSuccess<LessonRepository>(() =>
  createLessonRepository().then((created) => created.repository),
);

const getAnswerDraftRepository = rememberSuccess<AnswerDraftStore>(() =>
  createAnswerDraftRepository().then(
    (created) => {
      console.log(`answer draft repository mode=${created.mode}`);
      return created.repository;
    },
  ),
);

const getAnswerReflectionRepository = rememberSuccess<AnswerReflectionStore>(() =>
  createAnswerReflectionRepository().then(
    (created) => {
      console.log(`answer reflection repository mode=${created.mode}`);
      return created.repository;
    },
  ),
);

function getBacklogAnswerReflector(): BacklogReplyConnector {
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
        platformAuthEnforced: isPlatformAuthEnforced(),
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

app.http("getSourceAccess", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "catalog/source-access",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "authenticated");
    if (authz.denied) {
      return authz.denied;
    }
    const [catalog, defaultTenantId] = await Promise.all([
      resolveCatalogRepo(),
      getDefaultTenantId(),
    ]);
    const result = await handleGetSourceAccess(
      {
        tenantId: request.query.get("tenantId") ?? undefined,
        homeId: request.query.get("homeId") ?? undefined,
      },
      { ...(await labelDocumentDeps()), catalog, defaultTenantId },
    );
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("setSourceAccess", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "catalog/source-access",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "approver");
    if (authz.denied) {
      return authz.denied;
    }
    const [catalog, defaultTenantId] = await Promise.all([
      resolveCatalogRepo(),
      getDefaultTenantId(),
    ]);
    const actor = authz.decision.actorHint ?? defaultServiceActor;
    const result = await handleSetSourceAccess(
      await request.json().catch(() => null),
      actor,
      { ...(await labelDocumentDeps()), catalog, defaultTenantId },
    );
    context.log("set source access", { actor, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("deleteWithdrawnText", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "catalog/source-access/delete-withdrawn",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "approver");
    if (authz.denied) {
      return authz.denied;
    }
    const [deps, audits] = await Promise.all([labelDocumentDeps(), getAuditRepository()]);
    const actor = authz.decision.actorHint ?? defaultServiceActor;
    const result = await handleDeleteWithdrawnText(
      await request.json().catch(() => null),
      actor,
      { ...deps, audits },
    );
    context.log("delete withdrawn text", { actor, status: result.status });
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
    const [repository, taxonomy] = await Promise.all([
      getIntakeRepository(),
      getTaxonomyRepository(),
    ]);
    const result = await handleGetInquiryLabels(inquiryId, { repository, taxonomy });
    context.log("get inquiry labels", { inquiryId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("reclassifyInquiry", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "inquiries/{inquiryId}/reclassify",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
    const inquiryId = request.params.inquiryId ?? "";
    const [repository, taxonomy, documents, generations, drafts, audits] =
      await Promise.all([
        getIntakeRepository(),
        getTaxonomyReady(),
        getKnowledgeDocumentRepository(),
        getKnowledgeGenerationRepository(),
        getAnswerDraftRepository(),
        getAuditRepository(),
      ]);
    const assigner = createLabelAssignerFromEnv(process.env, {
      repository: taxonomy.repository,
      documents,
      generations,
    });
    const result = await handleReclassifyInquiry(inquiryId, {
      repository,
      taxonomy: taxonomy.repository,
      drafts,
      audits,
      assigner,
    });
    context.log("reclassify inquiry", { inquiryId, status: result.status });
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

    const [repository, taxonomy, audits] = await Promise.all([
      getIntakeRepository(),
      getTaxonomyRepository(),
      getAuditRepository(),
    ]);
    const result = await handleConfirmInquiryLabels(inquiryId, json, {
      repository,
      taxonomy,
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
    const [inquiries, drafts, defaultTenantId] = await Promise.all([
      getIntakeRepository(),
      getAnswerDraftRepository(),
      getDefaultTenantId(),
    ]);
    const result = await handleListOperationsInquiries(
      {
        inquiries,
        drafts,
        defaultTenantId,
        backlogReplyMode: getBacklogAnswerReflector().mode,
      },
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
    const [documents, generations, taxonomy, defaultTenantId] = await Promise.all([
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
      getTaxonomyRepository(),
      getDefaultTenantId(),
    ]);
    const result = await handleIndexKnowledgeDocument(json, {
      documents,
      generations,
      taxonomy,
      defaultTenantId,
    });
    context.log("index knowledge document", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

/** Asks the catalog every time, so an ended permission counts at once. */
const sourceOf: SourceOf = async (home) =>
  productSourceOf(await getCatalogRepository(), home);

async function registeredDocumentDeps() {
  const [documents, generations, taxonomy, audits, defaultTenantId] =
    await Promise.all([
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
      getTaxonomyRepository(),
      getAuditRepository(),
      getDefaultTenantId(),
    ]);
  return { documents, generations, taxonomy, audits, defaultTenantId, sourceOf };
}

app.http("listRegisteredDocuments", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "knowledge/documents",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "authenticated");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleListRegisteredDocuments(
      {
        tenantId: request.query.get("tenantId") ?? undefined,
        homeId: request.query.get("homeId") ?? undefined,
      },
      await registeredDocumentDeps(),
    );
    return { status: result.status, jsonBody: result.body };
  },
});

const productFiles = createProductSourceReaderFromEnv();
const readReference = createReferenceReader({
  hosts: referenceHostsFromEnv(process.env),
  files: productFiles,
});

app.http("registerReference", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "knowledge/references",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "approver");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleRegisterReference(await request.json().catch(() => null), {
      ...(await registeredDocumentDeps()),
      readReference,
    });
    context.log("register reference", {
      actor: authz.decision.actorHint ?? defaultServiceActor,
      status: result.status,
    });
    return { status: result.status, jsonBody: result.body };
  },
});

async function lessonDeps() {
  return {
    lessons: await getLessonRepository(),
    defaultTenantId: await getDefaultTenantId(),
    model: process.env.AZURE_OPENAI_DEPLOYMENT?.trim() || undefined,
  };
}

async function operationDeps() {
  const [lessons, catalog, inquiries, drafts, documents, generations] =
    await Promise.all([
      lessonDeps(),
      resolveCatalogRepo(),
      getIntakeRepository(),
      getAnswerDraftRepository(),
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
    ]);
  return { ...lessons, catalog, inquiries, drafts, documents, generations };
}

app.http("listAnswerLessons", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "answer-lessons",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleListLessons(await lessonDeps());
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("decideAnswerLesson", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "answer-lessons/{lessonId}/decisions",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "approver");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleDecideLesson(
      request.params.lessonId ?? "",
      await request.json().catch(() => null),
      authz.decision.actorHint ?? defaultServiceActor,
      await lessonDeps(),
    );
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("getLessonOperation", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "answer-lesson-operation",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "approver");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleOperationSummary(await operationDeps());
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("getLabelSuggestionSummary", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "label-suggestion-summary",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "approver");
    if (authz.denied) {
      return authz.denied;
    }
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      return { status: 503, jsonBody: { error: "unavailable", message: "no database" } };
    }
    const [suggestions, audits, drafts, defaultTenantId] = await Promise.all([
      createLabelSuggestionRepository({ databaseUrl }),
      getAuditRepository(),
      getAnswerDraftRepository(),
      getDefaultTenantId(),
    ]);
    const result = await handleLabelSuggestionSummary(
      {
        tenantId: request.query.get("tenantId") ?? undefined,
        homeId: request.query.get("homeId") ?? undefined,
      },
      { suggestions, audits, drafts, defaultTenantId },
    );
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("proposeAnswerLessons", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "answer-lesson-proposals",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "approver");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleProposeLessons(
      authz.decision.actorHint ?? defaultServiceActor,
      { ...(await operationDeps()), ai: azureOpenAIConfigFromEnv(process.env) },
    );
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("exportAnswerLessons", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "answer-lesson-file",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "approver");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleExportLessons(await operationDeps());
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("importAnswerLessons", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "answer-lesson-file",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "approver");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleImportLessons(
      await request.json().catch(() => null),
      authz.decision.actorHint ?? defaultServiceActor,
      await operationDeps(),
    );
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("addAnswerLesson", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "answer-lessons",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "approver");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleAddLesson(
      await request.json().catch(() => null),
      authz.decision.actorHint ?? defaultServiceActor,
      await operationDeps(),
    );
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("getLessonTrial", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "answer-lessons/{lessonId}/trial",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "approver");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleLessonTrial(
      request.params.lessonId ?? "",
      await lessonDeps(),
    );
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("recordLessonTest", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "answer-lessons/{lessonId}/tests",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "approver");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleRecordLessonTest(
      request.params.lessonId ?? "",
      await request.json().catch(() => null),
      await lessonDeps(),
    );
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("listProductTools", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "knowledge/tools",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleListProductTools(
      {
        tenantId: request.query.get("tenantId") ?? undefined,
        homeId: request.query.get("homeId") ?? undefined,
      },
      { ...(await registeredDocumentDeps()), files: productFiles },
    );
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("listAnswerGaps", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "knowledge/gaps",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "authenticated");
    if (authz.denied) {
      return authz.denied;
    }
    const [inquiries, drafts, defaultTenantId] = await Promise.all([
      getIntakeRepository(),
      getAnswerDraftRepository(),
      getDefaultTenantId(),
    ]);
    return {
      status: 200,
      jsonBody: await handleListAnswerGaps(
        {
          tenantId: request.query.get("tenantId") ?? undefined,
          homeId: request.query.get("homeId") ?? undefined,
        },
        { inquiries, drafts, defaultTenantId },
      ),
    };
  },
});

app.http("deleteRegisteredDocument", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "knowledge/documents/{documentId}/delete",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "approver");
    if (authz.denied) {
      return authz.denied;
    }
    const documentId = request.params.documentId ?? "";
    const result = await handleDeleteRegisteredDocument(
      documentId,
      await request.json().catch(() => null),
      authz.decision.actorHint ?? defaultServiceActor,
      await registeredDocumentDeps(),
    );
    context.log("delete registered document", { documentId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("searchKnowledgeByLabels", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "knowledge/search",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "authenticated");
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
    const [documents, generations, taxonomy, defaultTenantId] = await Promise.all([
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
      getTaxonomyRepository(),
      getDefaultTenantId(),
    ]);
    const result = await handleSearchByLabels(json, {
      documents,
      generations,
      taxonomy,
      defaultTenantId,
      sourceOf,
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
    const authz = requireAuthz(request, "authenticated");
    if (authz.denied) {
      return authz.denied;
    }
    const inquiryId = request.params.inquiryId;
    const [documents, generations, taxonomy, inquiries, defaultTenantId] = await Promise.all([
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
      getTaxonomyRepository(),
      getIntakeRepository(),
      getDefaultTenantId(),
    ]);
    const result = await handleSearchForInquiry(inquiryId ?? "", {
      documents,
      generations,
      taxonomy,
      inquiries,
      defaultTenantId,
      sourceOf,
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

async function maintenanceDeps() {
  const [taxonomy, documents, generations, defaultTenantId] = await Promise.all([
    getTaxonomyRepository(),
    getKnowledgeDocumentRepository(),
    getKnowledgeGenerationRepository(),
    getDefaultTenantId(),
  ]);
  return { taxonomy, documents, generations, defaultTenantId };
}

app.http("getTaxonomy", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "taxonomy",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "authenticated");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleGetTaxonomy(
      {
        tenantId: request.query.get("tenantId") ?? undefined,
        homeId: request.query.get("homeId") ?? undefined,
      },
      await maintenanceDeps(),
    );
    context.log("get taxonomy", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("addTaxonomyLabel", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "taxonomy/labels",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "approver");
    if (authz.denied) {
      return authz.denied;
    }
    // A missing or broken body fails the schema check.
    const body: unknown = await request.json().catch(() => null);
    const [deps, audits] = await Promise.all([maintenanceDeps(), getAuditRepository()]);
    const result = await handleAddTaxonomyLabel(
      body,
      authz.decision.actorHint ?? defaultServiceActor,
      { ...deps, audits },
    );
    context.log("add taxonomy label", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("deprecateTaxonomyLabel", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "taxonomy/deprecate",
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
    const result = await handleDeprecateTaxonomyLabel(json, await maintenanceDeps());
    context.log("deprecate taxonomy label", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("mergeTaxonomyLabels", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "taxonomy/merge",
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
    const result = await handleMergeTaxonomyLabels(json, await maintenanceDeps());
    context.log("merge taxonomy labels", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

const getLabelDocumentRepository = rememberSuccess(async () =>
  createLabelDocumentRepository({ documents: await getKnowledgeDocumentRepository() }),
);

async function taxonomyProposalDeps(): Promise<TaxonomyProposalDeps> {
  const [taxonomy, inquiries, catalog, labelDocuments, defaultTenantId] =
    await Promise.all([
      getTaxonomyReady(),
      getIntakeRepository(),
      resolveCatalogRepo(),
      getLabelDocumentRepository(),
      getDefaultTenantId(),
    ]);
  return {
    labelDocuments,
    taxonomy: taxonomy.repository,
    proposals: taxonomy.proposals,
    inquiries,
    catalog,
    defaultTenantId,
    companyGithubRepository:
      process.env.GITHUB_DEFAULT_REPOSITORY ?? "NPCdotcom/Alterock",
  };
}

app.http("getTaxonomyProposal", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "taxonomy/proposals/latest",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "authenticated");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleGetTaxonomyProposal(
      {
        tenantId: request.query.get("tenantId") ?? undefined,
        homeId: request.query.get("homeId") ?? undefined,
      },
      await taxonomyProposalDeps(),
    );
    return { status: result.status, jsonBody: result.body };
  },
});

function labelWorkRoute(
  name: string,
  route: string,
  role: "agent" | "approver",
  run: (
    input: { body: unknown; actor: string; proposalId: string },
    deps: TaxonomyProposalDeps,
  ) => Promise<{ status: number; body: unknown }>,
) {
  app.http(name, {
    methods: ["POST"],
    authLevel: "anonymous",
    route,
    handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
      const authz = requireAuthz(request, role);
      if (authz.denied) {
        return authz.denied;
      }
      // A missing or broken body fails the schema check of each handler.
      const body: unknown = await request.json().catch(() => null);
      const result = await run(
        {
          body,
          actor: authz.decision.actorHint ?? defaultServiceActor,
          proposalId: request.params.proposalId ?? "",
        },
        await taxonomyProposalDeps(),
      );
      context.log(name, { status: result.status });
      return { status: result.status, jsonBody: result.body };
    },
  });
}

labelWorkRoute("requestTaxonomyProposal", "taxonomy/proposals", "agent", (input, deps) =>
  handleRequestTaxonomyProposal(input.body, input.actor, deps),
);
labelWorkRoute(
  "applyTaxonomyProposal",
  "taxonomy/proposals/{proposalId}/apply",
  "approver",
  (input, deps) =>
    handleApplyTaxonomyProposal(input.proposalId, input.body, input.actor, deps),
);
labelWorkRoute(
  "dismissTaxonomyProposal",
  "taxonomy/proposals/{proposalId}/dismiss",
  "approver",
  (input, deps) => handleDismissTaxonomyProposal(input.proposalId, input.actor, deps),
);
labelWorkRoute("importInquiries", "inquiry-imports", "agent", (input, deps) =>
  handleImportInquiries(input.body, input.actor, deps),
);
labelWorkRoute("classifyUnlabeled", "inquiry-imports/classify", "agent", (input, deps) =>
  handleClassifyUnlabeled(input.body, deps),
);

async function labelDocumentDeps(): Promise<LabelDocumentHandlerDeps> {
  const [shared, documents, generations] = await Promise.all([
    taxonomyProposalDeps(),
    getKnowledgeDocumentRepository(),
    getKnowledgeGenerationRepository(),
  ]);
  return { ...shared, documents, generations };
}

app.http("getLabelDocuments", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "label-documents",
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "authenticated");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleGetLabelDocuments(
      {
        tenantId: request.query.get("tenantId") ?? undefined,
        homeId: request.query.get("homeId") ?? undefined,
      },
      await labelDocumentDeps(),
    );
    return { status: result.status, jsonBody: result.body };
  },
});

function labelDocumentRoute(
  name: string,
  route: string,
  role: "agent" | "approver",
  run: (
    input: { body: unknown; actor: string; documentId: string },
    deps: LabelDocumentHandlerDeps,
  ) => ReturnType<typeof handleGetLabelDocuments>,
) {
  app.http(name, {
    methods: ["POST"],
    authLevel: "anonymous",
    route,
    handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
      const authz = requireAuthz(request, role);
      if (authz.denied) {
        return authz.denied;
      }
      const body: unknown = await request.json().catch(() => null);
      const result = await run(
        {
          body,
          actor: authz.decision.actorHint ?? defaultServiceActor,
          documentId: request.params.documentId ?? "",
        },
        await labelDocumentDeps(),
      );
      context.log(name, { status: result.status });
      return { status: result.status, jsonBody: result.body };
    },
  });
}

labelDocumentRoute("requestLabelDocument", "label-documents", "agent", (input, deps) =>
  handleRequestLabelDocument(input.body, input.actor, deps),
);
labelDocumentRoute(
  "publishLabelDocument",
  "label-documents/{documentId}/publish",
  "approver",
  (input, deps) =>
    handlePublishLabelDocument(input.documentId, input.body, input.actor, deps),
);
labelDocumentRoute(
  "undoLabelDocument",
  "label-documents/{documentId}/undo",
  "approver",
  (input, deps) => handleUndoLabelDocument(input.documentId, input.actor, deps),
);
labelDocumentRoute(
  "dismissLabelDocument",
  "label-documents/{documentId}/dismiss",
  "approver",
  (input, deps) => handleDismissLabelDocument(input.documentId, input.actor, deps),
);
labelDocumentRoute(
  "confirmLabelDocument",
  "label-documents/{documentId}/confirm",
  "approver",
  (input, deps) =>
    handleConfirmLabelDocument(input.documentId, input.body, input.actor, deps),
);
labelDocumentRoute("saveReceivedMaterial", "received-materials", "approver", (input, deps) =>
  handleSaveReceivedMaterial(input.body, input.actor, deps),
);
labelDocumentRoute(
  "deleteReceivedMaterial",
  "received-materials/{documentId}/delete",
  "approver",
  async (input, deps) =>
    handleDeleteReceivedMaterial(input.documentId, input.body, input.actor, {
      ...deps,
      audits: await getAuditRepository(),
    }),
);

app.http("listKnowledgeGenerations", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "knowledge/generations",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "authenticated");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleListKnowledgeGenerations(
      {
        tenantId: request.query.get("tenantId") ?? undefined,
        homeId: request.query.get("homeId") ?? undefined,
      },
      await maintenanceDeps(),
    );
    context.log("list knowledge generations", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("createKnowledgeGenerationSuccessor", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "knowledge/generations/successor",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
    let json: unknown = {};
    try {
      const text = await request.text();
      json = text ? JSON.parse(text) : {};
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
    const result = await handleCreateKnowledgeGenerationSuccessor(
      json,
      await maintenanceDeps(),
    );
    context.log("create knowledge generation successor", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("reindexKnowledgeGeneration", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "knowledge/generations/{generationId}/reindex",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
    let json: unknown = {};
    try {
      const text = await request.text();
      json = text ? JSON.parse(text) : {};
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
    const result = await handleReindexKnowledgeGeneration(
      request.params.generationId ?? "",
      json,
      await maintenanceDeps(),
    );
    context.log("reindex knowledge generation", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("alignKnowledgeGenerationLabels", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "knowledge/generations/{generationId}/align-labels",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
    const result = await handleAlignKnowledgeGenerationLabels(
      request.params.generationId ?? "",
      await maintenanceDeps(),
    );
    context.log("align knowledge generation labels", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("activateKnowledgeGenerationHttp", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "knowledge/generations/{generationId}/activate",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
    let json: unknown = {};
    try {
      const text = await request.text();
      json = text ? JSON.parse(text) : {};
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
    const result = await handleActivateKnowledgeGeneration(
      request.params.generationId ?? "",
      json,
      await maintenanceDeps(),
    );
    context.log("activate knowledge generation", { status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("rollbackKnowledgeGenerationHttp", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "knowledge/generations/rollback",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
    let json: unknown = {};
    try {
      const text = await request.text();
      json = text ? JSON.parse(text) : {};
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
    const result = await handleRollbackKnowledgeGeneration(
      json,
      await maintenanceDeps(),
    );
    context.log("rollback knowledge generation", { status: result.status });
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
    const [drafts, inquiries, documents, generations, taxonomy] = await Promise.all([
      getAnswerDraftRepository(),
      getIntakeRepository(),
      getKnowledgeDocumentRepository(),
      getKnowledgeGenerationRepository(),
      getTaxonomyRepository(),
    ]);
    const result = await handleGenerateAnswerDraft(inquiryId, json, {
      drafts,
      inquiries,
      documents,
      generations,
      taxonomy,
      sourceOf,
      composer: await getAnswerDraftComposer(),
      // One set for the whole installation, whichever tenant asked.
      lessonsOf: async () =>
        listAdoptedLessons(
          await getLessonRepository(),
          await getDefaultTenantId(),
        ),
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
    const reviewAuthz = requireAuthz(request, requiredRoleForReview(json));
    if (reviewAuthz.denied) {
      return reviewAuthz.denied;
    }
    const [drafts, inquiries, documents, generations, taxonomy, audits] =
      await Promise.all([
        getAnswerDraftRepository(),
        getIntakeRepository(),
        getKnowledgeDocumentRepository(),
        getKnowledgeGenerationRepository(),
        getTaxonomyRepository(),
        getAuditRepository(),
      ]);
    const result = await handleDecideAnswerDraftReview(draftId, withSignedInActor(json, reviewAuthz.decision), {
      drafts,
      inquiries,
      documents,
      generations,
      taxonomy,
      audits,
    });
    context.log("review answer draft", { draftId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("reopenAnswerDraft", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "answer-drafts/{draftId}/reopen",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
    const draftId = request.params.draftId ?? "";
    const json = await request.json().catch(() => null);
    const [drafts, inquiries, documents, generations, taxonomy, reflections, audits] =
      await Promise.all([
        getAnswerDraftRepository(),
        getIntakeRepository(),
        getKnowledgeDocumentRepository(),
        getKnowledgeGenerationRepository(),
        getTaxonomyRepository(),
        getAnswerReflectionRepository(),
        getAuditRepository(),
      ]);
    const result = await handleReopenAnswerDraft(
      draftId,
      withSignedInActor(json, authz.decision),
      { drafts, inquiries, documents, generations, taxonomy, reflections, audits },
    );
    context.log("reopen answer draft", { draftId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("listReviewComments", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "inquiries/{inquiryId}/review-comments",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
    const inquiryId = request.params.inquiryId ?? "";
    const result = await handleListReviewComments(inquiryId, {
      drafts: await getAnswerDraftRepository(),
    });
    context.log("list review comments", { inquiryId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("listAnswerDraftHistory", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "inquiries/{inquiryId}/answer-drafts/history",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
    const inquiryId = request.params.inquiryId ?? "";
    const result = await handleListDraftHistory(inquiryId, {
      drafts: await getAnswerDraftRepository(),
    });
    context.log("list answer draft history", { inquiryId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("addReviewComment", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "answer-drafts/{draftId}/comments",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
    const draftId = request.params.draftId ?? "";
    const json = await request.json().catch(() => null);
    const result = await handleAddReviewComment(
      draftId,
      withSignedInActor(json, authz.decision),
      { drafts: await getAnswerDraftRepository() },
    );
    context.log("add review comment", { draftId, status: result.status });
    return { status: result.status, jsonBody: result.body };
  },
});

app.http("promoteApprovedAnswerToKnowledge", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "answer-drafts/{draftId}/promote-knowledge",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const authz = requireAuthz(request, "agent");
    if (authz.denied) {
      return authz.denied;
    }
    const draftId = request.params.draftId ?? "";
    const [drafts, inquiries, documents, generations, taxonomy] =
      await Promise.all([
        getAnswerDraftRepository(),
        getIntakeRepository(),
        getKnowledgeDocumentRepository(),
        getKnowledgeGenerationRepository(),
        getTaxonomyRepository(),
      ]);
    const result = await handlePromoteApprovedAnswerToKnowledge(draftId, {
      drafts,
      inquiries,
      documents,
      generations,
      taxonomy,
    });
    context.log("promote approved answer to knowledge", {
      draftId,
      status: result.status,
    });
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
