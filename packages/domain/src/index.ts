export type Sensitivity = "public" | "internal" | "confidential" | "restricted";

export type Role = "agent" | "approver";

export type InquiryStatus =
  | "received"
  | "labeling"
  | "transferred"
  | "drafting"
  | "in_review"
  | "approved"
  | "reflected"
  | "needs_human"
  | "failed";

export interface InquiryRef {
  id: string;
  tenantId: string;
  backlogProject: string;
  backlogIssueKey: string;
  githubIssueNumber?: number;
  status: InquiryStatus;
  sensitivity: Sensitivity;
}

export interface TaxonomyLabel {
  id: string;
  key: string;
  displayName: string;
  aliases: string[];
  status: "active" | "deprecated" | "merged";
}

export type JobKind =
  | "ingest"
  | "classify"
  | "reclassify"
  | "embed"
  | "reindex"
  | "purge"
  | "draft"
  | "reflect"
  | "fetch-canonical-issue"
  | "ensure-github-link";

export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "poison";

export interface MaintenanceJob {
  id: string;
  tenantId: string;
  kind: JobKind;
  status: JobStatus;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export function inquiryIdempotencyKey(
  tenantId: string,
  backlogProject: string,
  backlogIssueKey: string,
): string {
  return `${tenantId}:${backlogProject}:${backlogIssueKey}`;
}

export { acceptSourceEvent } from "./intake/accept-source-event.js";
export { MockLabelAssigner } from "./classify/assign-labels.js";
export type { LabelAssigner } from "./classify/assign-labels.js";
export {
  AzureOpenAILabelAssigner,
  createLabelAssignerFromEnv,
  resolveLabelAssignerMode,
} from "./classify/azure-openai-label-assigner.js";
export type {
  AzureOpenAILabelAssignerConfig,
  LabelAssignerMode,
} from "./classify/azure-openai-label-assigner.js";
export {
  loadTaxonomyKeyCanonicalizer,
  resolveActiveTaxonomyKey,
} from "./taxonomy/resolve-active-key.js";
export { findPastQaLabelHints } from "./classify/past-qa-label-hints.js";
export type {
  PastQaLabelHint,
  PastQaLabelHintsDeps,
} from "./classify/past-qa-label-hints.js";
export { reclassifyInquiry } from "./classify/reclassify-inquiry.js";
export type { ReclassifyInquiryResult } from "./classify/reclassify-inquiry.js";
export {
  processClassifyInquiry,
  resolveClassifyMessage,
} from "./classify/process-classify-inquiry.js";
export type { ClassifyInquiryResult } from "./classify/process-classify-inquiry.js";
export { confirmInquiryLabels } from "./classify/confirm-inquiry-labels.js";
export type { ConfirmInquiryLabelsResult } from "./classify/confirm-inquiry-labels.js";
export {
  ensureTenantProductCatalog,
  listCatalogProducts,
  listCatalogTenants,
} from "./catalog/ensure-tenant-product-catalog.js";
export type { EnsureTenantProductCatalogResult } from "./catalog/ensure-tenant-product-catalog.js";
export { InMemoryTenantProductCatalogRepository } from "./catalog/in-memory-catalog-repository.js";
export {
  isPathCovered,
  mayUseProductFile,
  productFileOf,
  productSourceOf,
  setProductSourceAccess,
} from "./catalog/product-source-access.js";
export type { ProductSource } from "./catalog/product-source-access.js";
export { registerProduct } from "./catalog/register-product.js";
export type {
  RegisterProductInput,
  RegisterProductResult,
} from "./catalog/register-product.js";
export {
  bindProductGitHubRepository,
  discoverGitHubOrgRepositories,
} from "./catalog/github-org-discovery.js";
export type {
  BindProductGitHubRepositoryResult,
  DiscoverGitHubOrgRepositoriesResult,
  GitHubOrgRepository,
  GitHubOrgRepositoryLister,
} from "./catalog/github-org-discovery.js";
export {
  exportCatalogSnapshot,
  importCatalogSnapshot,
} from "./catalog/catalog-snapshot.js";
export type {
  CatalogSnapshotV1,
  ExportCatalogSnapshotResult,
  ImportCatalogSnapshotResult,
} from "./catalog/catalog-snapshot.js";
export { registerBacklogProjectAllow } from "./catalog/register-backlog-allow.js";
export type { RegisterBacklogAllowResult } from "./catalog/register-backlog-allow.js";
export { registerConnectorCredentialRef } from "./catalog/register-credential-ref.js";
export type { RegisterCredentialRefResult } from "./catalog/register-credential-ref.js";
export { resolveCatalogScope } from "./catalog/resolve-catalog-scope.js";
export type { ResolveCatalogScopeResult } from "./catalog/resolve-catalog-scope.js";
export {
  EnvSecretValueLoader,
  loadConnectorSecret,
  resolveCredentialRef,
} from "./catalog/resolve-credential-ref.js";
export type {
  LoadConnectorSecretResult,
  ResolveCredentialRefResult,
  SecretValueLoader,
} from "./catalog/resolve-credential-ref.js";
export {
  buildIntakeRuntimeConfigFromCatalog,
  resolveIntakeRoutingFromCatalog,
} from "./catalog/resolve-intake-routing-from-catalog.js";
export type { ResolveIntakeRoutingFromCatalogResult } from "./catalog/resolve-intake-routing-from-catalog.js";
export {
  backlogAllowSeedFromEnv,
  DEFAULT_BACKLOG_ALLOW_SEED,
  DEFAULT_PRODUCT_SEED,
  DEFAULT_TENANT_SEED,
} from "./catalog/seed-default-catalog.js";
export type {
  BacklogProjectAllowRecord,
  CatalogEntityStatus,
  CatalogScope,
  ConnectorCredentialRefRecord,
  CredentialKind,
  ProductRecord,
  ProductSourceAccess,
  TenantKind,
  TenantProductCatalogRepository,
  TenantProductCatalogSnapshot,
  TenantRecord,
} from "./catalog/types.js";
export { CatalogLabelAssigner } from "./taxonomy/catalog-label-assigner.js";
export {
  ensureTaxonomyCatalog,
  listActiveTaxonomyLabels,
} from "./taxonomy/ensure-taxonomy-catalog.js";
export {
  addTaxonomyLabel,
  deprecateTaxonomyLabel,
  mergeTaxonomyLabels,
} from "./taxonomy/edit-taxonomy.js";
export type { EditTaxonomyResult } from "./taxonomy/edit-taxonomy.js";
export {
  applyTaxonomyProposal,
  dismissTaxonomyProposal,
  listHomeInquiries,
  runNextTaxonomyProposal,
} from "./taxonomy/taxonomy-proposals.js";
export type {
  DecideTaxonomyProposalResult,
  RunTaxonomyProposalResult,
} from "./taxonomy/taxonomy-proposals.js";
export {
  AzureOpenAITaxonomyProposer,
  buildProposerPrompt,
  createTaxonomyProposerFromEnv,
} from "./taxonomy/taxonomy-proposer.js";
export type {
  TaxonomyProposer,
  TaxonomyProposerInput,
} from "./taxonomy/taxonomy-proposer.js";
export { InMemoryTaxonomyProposalRepository } from "./taxonomy/in-memory-proposal-repository.js";
export { isOpenProposal } from "./taxonomy/proposal-types.js";
export type * from "./taxonomy/proposal-types.js";
export { InMemoryTaxonomyRepository } from "./taxonomy/in-memory-taxonomy-repository.js";
export { DEFAULT_TAXONOMY_SEED } from "./taxonomy/seed-default-catalog.js";
export {
  taxonomyHomeKey,
  taxonomyNaturalKey,
} from "./taxonomy/types.js";
export type {
  TaxonomyCatalogSnapshot,
  TaxonomyHomeKey,
  TaxonomyLabelDraft,
  TaxonomyLabelRecord,
  TaxonomyRepository,
  TaxonomyVersionRecord,
} from "./taxonomy/types.js";
export {
  indexKnowledgeDocument,
  knowledgeDocumentNaturalKey,
} from "./retrieval/index-knowledge-document.js";
export {
  deleteRegisteredDocument,
  listRegisteredDocuments,
  productCopyRecord,
} from "./retrieval/registered-documents.js";
export type { DeleteRegisteredDocumentResult } from "./retrieval/registered-documents.js";
export type { IndexKnowledgeDocumentResult } from "./retrieval/index-knowledge-document.js";
export {
  resolveDocumentShareVisibility,
  searchDocumentsByLabels,
  searchDocumentsForInquiry,
} from "./retrieval/search-documents-by-labels.js";
export type { SourceOf } from "./retrieval/search-documents-by-labels.js";
export {
  similarityScore,
  tokenizeForSimilarity,
} from "./retrieval/word-similarity.js";
export { reindexDocumentsIntoGeneration } from "./retrieval/reindex-documents-into-generation.js";
export type { ReindexDocumentsIntoGenerationResult } from "./retrieval/reindex-documents-into-generation.js";
export { alignGenerationDocumentLabels } from "./retrieval/align-generation-document-labels.js";
export type { AlignGenerationDocumentLabelsResult } from "./retrieval/align-generation-document-labels.js";
export {
  composeApprovedQaKnowledgeBody,
  promoteApprovedAnswerToKnowledge,
} from "./retrieval/promote-approved-answer-to-knowledge.js";
export type { PromoteApprovedAnswerToKnowledgeResult } from "./retrieval/promote-approved-answer-to-knowledge.js";
export { registerReference } from "./retrieval/register-reference.js";
export type {
  ReadReference,
  ReferenceRejection,
} from "./retrieval/register-reference.js";
export { InMemoryKnowledgeDocumentRepository } from "./retrieval/in-memory-document-repository.js";
export type {
  DocumentShareBasis,
  KnowledgeDocumentRecord,
  KnowledgeDocumentRepository,
  KnowledgeDocumentSource,
  KnowledgeShareScope,
  LabelSearchCriteria,
  LabelSearchHit,
  LabelSearchResult,
} from "./retrieval/types.js";
export {
  AzureOpenAIDraftComposer,
  createAnswerDraftComposerFromEnv,
  MockAnswerDraftComposer,
  resolveAnswerDraftComposerMode,
} from "./draft/answer-draft-composer.js";
export type {
  AnswerDraftComposer,
  AnswerDraftComposerMode,
  ComposeAnswerDraftInput,
  ComposeAnswerDraftResult,
} from "./draft/answer-draft-composer.js";
export {
  AzureOpenAIUnifiedInquiryComposer,
  resolveInquiryPipelineMode,
} from "./draft/unified-inquiry-composer.js";
export type {
  UnifiedInquiryComposeResult,
  UnifiedInquiryComposerConfig,
} from "./draft/unified-inquiry-composer.js";
export { createPipelineAwareDraftComposerFromEnv } from "./draft/pipeline-draft-composer.js";
export {
  azureOpenAIConfigFromEnv,
  failureReason,
  type AzureOpenAIConfig,
} from "./ai/azure-openai-json.js";
export { cosine, createEmbed, type Embed } from "./ai/azure-openai-embeddings.js";
export { InMemoryLabelSuggestionRepository } from "./suggest/in-memory-label-suggestion-repository.js";
export {
  recordLabelSuggestions,
  type RecordLabelSuggestionsResult,
} from "./suggest/record-label-suggestions.js";
export {
  summarizeLabelSuggestions,
  type LabelSuggestionSummary,
} from "./suggest/summarize-label-suggestions.js";
export type {
  DocumentVector,
  LabelCandidate,
  LabelSuggestionRecord,
  LabelSuggestionRepository,
  PendingInquiry,
} from "./suggest/types.js";
export { answerDraftRules } from "./draft/answer-draft-prompt.js";
export {
  ANSWER_LESSONS,
  decideLesson,
  InMemoryLessonRepository,
  LESSON_SITUATIONS,
  lessonSetKey,
  listAdoptedLessons,
  listLessons,
  recordLessonTest,
  trialOf,
  type AddedLesson,
  type AnswerLesson,
  type ComparisonResult,
  type LessonDecision,
  type LessonRepository,
  type LessonState,
  type LessonStatus,
  type LessonTest,
} from "./draft/answer-lessons.js";
export {
  addCandidate,
  exportLessons,
  LESSON_FILE_FORMAT,
  LESSON_LIMITS,
  proposeLessons,
  type LessonFile,
  type LessonText,
} from "./draft/lesson-candidates.js";
export {
  findProductData,
  productDataOf,
  type ProductData,
  type ProductDataFinding,
} from "./draft/lesson-product-data.js";
export {
  summarizeOperation,
  type OperationPattern,
  type OperationSummary,
} from "./draft/operation-summary.js";
export {
  findProductTools,
  OFFICIAL_TOOLS,
  type OfficialTool,
  type ProductTools,
} from "./retrieval/official-tools.js";
export { generateAnswerDraft } from "./draft/generate-answer-draft.js";
export type { GenerateAnswerDraftResult } from "./draft/generate-answer-draft.js";
export { editAnswerDraft } from "./draft/edit-answer-draft.js";
export type { EditAnswerDraftResult } from "./draft/edit-answer-draft.js";
export {
  reopenAnswerDraftReview,
  decideAnswerDraftReview,
  submitAnswerDraft,
} from "./draft/review-answer-draft.js";
export type {
  ReopenAnswerDraftResult,
  ReviewAnswerDraftResult,
} from "./draft/review-answer-draft.js";
export { addReviewComment } from "./draft/add-review-comment.js";
export type { AddReviewCommentResult } from "./draft/add-review-comment.js";
export type {
  InquiryReviewSummary,
  ReviewCommentRecord,
  ReviewReason,
  ReviewVerdict,
} from "./draft/types.js";
export { InMemoryAnswerDraftRepository } from "./draft/in-memory-draft-repository.js";
export { REVIEW_REASONS } from "./draft/types.js";
export type {
  AnswerDraftHistoryKind,
  AnswerDraftHistoryRecord,
  AnswerDraftRecord,
  AnswerDraftRepository,
  AnswerDraftSegment,
  AnswerDraftSegmentKind,
  AnswerDraftStatus,
} from "./draft/types.js";
export { composeReflectionBody } from "./reflection/compose-reflection-body.js";
export {
  BacklogReflectionError,
  reflectApprovedAnswer,
} from "./reflection/reflect-approved-answer.js";
export type { ReflectApprovedAnswerResult } from "./reflection/reflect-approved-answer.js";
export {
  GitHubReflectionError,
  reflectApprovedAnswerToGitHub,
} from "./reflection/reflect-approved-answer-to-github.js";
export type { ReflectApprovedAnswerToGitHubResult } from "./reflection/reflect-approved-answer-to-github.js";
export { InMemoryAnswerReflectionRepository } from "./reflection/in-memory-reflection-repository.js";
export {
  githubReflectionNaturalKey,
  reflectionNaturalKey,
} from "./reflection/types.js";
export type {
  AnswerReflectionRecord,
  AnswerReflectionRepository,
  AnswerReflectionStatus,
  AnswerReflectionTarget,
  BacklogAnswerReflector,
  GitHubAnswerReflector,
} from "./reflection/types.js";
export { listOperationsInquiries } from "./operations/list-operations-inquiries.js";
export type { ListOperationsInquiriesResult } from "./operations/list-operations-inquiries.js";
export { retryPoisonJob } from "./operations/retry-poison-job.js";
export type { RetryPoisonJobResult } from "./operations/retry-poison-job.js";
export { cancelPoisonJob } from "./operations/cancel-poison-job.js";
export type { CancelPoisonJobResult } from "./operations/cancel-poison-job.js";
export {
  DEFAULT_SERVICE_OPERATOR_ACTOR,
  resolveActor,
} from "./operations/resolve-actor.js";
export type {
  OperationsAttention,
  OperationsFocus,
  OperationsInquiryRow,
  OperationsJobView,
} from "./operations/types.js";
export { appendAuditRecord } from "./audit/append-audit-record.js";
export type { AppendAuditRecordResult } from "./audit/append-audit-record.js";
export { listAuditRecords } from "./audit/list-audit-records.js";
export type { ListAuditRecordsResult } from "./audit/list-audit-records.js";
export { emitAudit } from "./audit/emit-audit.js";
export { InMemoryAuditRepository } from "./audit/in-memory-audit-repository.js";
export type {
  AuditCategory,
  AuditRecord,
  AuditRepository,
} from "./audit/types.js";
export { ensureKnowledgeGeneration } from "./knowledge/ensure-knowledge-generation.js";
export type { EnsureKnowledgeGenerationResult } from "./knowledge/ensure-knowledge-generation.js";
export {
  activateKnowledgeGeneration,
  createKnowledgeGenerationSuccessor,
  rollbackKnowledgeGeneration,
} from "./knowledge/switch-knowledge-generation.js";
export type {
  ActivateKnowledgeGenerationResult,
  CreateKnowledgeGenerationSuccessorResult,
  RollbackKnowledgeGenerationResult,
} from "./knowledge/switch-knowledge-generation.js";
export { InMemoryKnowledgeGenerationRepository } from "./knowledge/in-memory-knowledge-generation-repository.js";
export {
  knowledgeGenerationNaturalKey,
  knowledgeHomeKey,
} from "./knowledge/types.js";
export type {
  KnowledgeGenerationKind,
  KnowledgeGenerationRecord,
  KnowledgeGenerationRepository,
  KnowledgeGenerationState,
  KnowledgeHomeKey,
} from "./knowledge/types.js";
export {
  classifyFetchFailure,
  computeBackoffDelayMs,
  isRetryableWorkerFailure,
} from "./intake/classify-failure.js";
export type { ClassifyFailureResult } from "./intake/classify-failure.js";
export { deriveSourceEventKey } from "./intake/derive-source-event-key.js";
export {
  FetchConnectorError,
  processFetchCanonicalIssue,
} from "./intake/fetch-canonical-issue.js";
export {
  GitHubConnectorError,
  processEnsureGitHubLink,
} from "./intake/ensure-github-link.js";
export {
  computeVisibilityTimeoutSeconds,
  DEFAULT_TRANSPORT_LEASE_MS,
  InMemoryJobQueueTransport,
  MAX_VISIBILITY_TIMEOUT_SECONDS,
  publishPendingInquiryAcceptedEvents,
  publishPendingIntakeJobs,
  queueNameForJobType,
} from "./intake/job-queue-publisher.js";
export type {
  PublishPendingInquiryAcceptedResult,
  PublishPendingIntakeJobsResult,
} from "./intake/job-queue-publisher.js";
export { InMemoryIntakeRepository } from "./intake/in-memory-repository.js";
export { IMPORT_SPACE_KEY, importInquiries } from "./intake/import-inquiries.js";
export type { ImportInquiryItem } from "./intake/import-inquiries.js";
export { resolveSourceRouting } from "./intake/resolve-source-routing.js";
export { validateSourceEvent } from "./intake/validate-source-event.js";
export { normalizeBacklogWebhook } from "./intake/normalize-backlog-webhook.js";
export type { NormalizeBacklogWebhookResult } from "./intake/normalize-backlog-webhook.js";
export type { FetchCanonicalIssueResult } from "./intake/fetch-canonical-issue.js";
export type { EnsureGitHubLinkResult } from "./intake/ensure-github-link.js";
export {
  githubInquiryMarker,
  INQUIRY_ACCEPTED_QUEUE_NAME,
  INTAKE_JOB_QUEUE_NAMES,
} from "./intake/types.js";
export type * from "./intake/types.js";
export {
  checkLabelDocument,
  MAX_SECTION_CHARS,
  sectionBody,
} from "./documents/check-label-document.js";
export {
  canHaveLabelDocument,
  collectLabelMaterials,
  filterSourcePaths,
  primaryLabelKey,
  questionsOfLabel,
} from "./documents/collect-label-materials.js";
export type { LabelMaterials } from "./documents/collect-label-materials.js";
export { draftLabelDocument } from "./documents/draft-label-document.js";
export type { DraftLabelDocumentResult } from "./documents/draft-label-document.js";
export {
  AzureOpenAILabelDocumentWriter,
  createLabelDocumentWriterFromEnv,
} from "./documents/label-document-writer.js";
export { InMemoryLabelDocumentRepository } from "./documents/in-memory-label-document-repository.js";
export {
  confirmLabelDocument,
  dismissLabelDocument,
  isLabelDocumentOutdated,
  listConfirmedAnswers,
  publishLabelDocument,
  requestLabelDocument,
  runNextLabelDocument,
  undoLabelDocument,
} from "./documents/label-document-flow.js";
export type {
  ChangeLabelDocumentResult,
  LabelDocumentDeps,
  RunLabelDocumentResult,
} from "./documents/label-document-flow.js";
export {
  deleteWithdrawnProductText,
  listWithdrawnProductText,
  withdrawnSourcesOf,
} from "./documents/withdrawn-product-text.js";
export { checkSourceChanges } from "./documents/check-source-changes.js";
export {
  deleteReceivedMaterial,
  saveReceivedMaterial,
} from "./documents/received-materials.js";
export { MAX_FILE_CHARS } from "./documents/collect-label-materials.js";
export type { LabelDocumentEvent, ReceivedMaterial, SourceCheck } from "./documents/store-types.js";
export type { WithdrawnProductText } from "./documents/withdrawn-product-text.js";
export { isOpenLabelDocument } from "./documents/store-types.js";
export type * from "./documents/store-types.js";
export type * from "./documents/types.js";
