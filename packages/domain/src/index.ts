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
  processClassifyInquiry,
  resolveClassifyMessage,
} from "./classify/process-classify-inquiry.js";
export type { ClassifyInquiryResult } from "./classify/process-classify-inquiry.js";
export { confirmInquiryLabels } from "./classify/confirm-inquiry-labels.js";
export type { ConfirmInquiryLabelsResult } from "./classify/confirm-inquiry-labels.js";
export { CatalogLabelAssigner } from "./taxonomy/catalog-label-assigner.js";
export {
  ensureTaxonomyCatalog,
  listActiveTaxonomyLabels,
} from "./taxonomy/ensure-taxonomy-catalog.js";
export {
  deprecateTaxonomyLabel,
  mergeTaxonomyLabels,
} from "./taxonomy/edit-taxonomy.js";
export type { EditTaxonomyResult } from "./taxonomy/edit-taxonomy.js";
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
export type { IndexKnowledgeDocumentResult } from "./retrieval/index-knowledge-document.js";
export {
  resolveDocumentShareVisibility,
  searchDocumentsByLabels,
  searchDocumentsForInquiry,
} from "./retrieval/search-documents-by-labels.js";
export { reindexDocumentsIntoGeneration } from "./retrieval/reindex-documents-into-generation.js";
export type { ReindexDocumentsIntoGenerationResult } from "./retrieval/reindex-documents-into-generation.js";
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
export { generateAnswerDraft } from "./draft/generate-answer-draft.js";
export type { GenerateAnswerDraftResult } from "./draft/generate-answer-draft.js";
export { editAnswerDraft } from "./draft/edit-answer-draft.js";
export type { EditAnswerDraftResult } from "./draft/edit-answer-draft.js";
export {
  decideAnswerDraftReview,
  submitAnswerDraft,
} from "./draft/review-answer-draft.js";
export type { ReviewAnswerDraftResult } from "./draft/review-answer-draft.js";
export { InMemoryAnswerDraftRepository } from "./draft/in-memory-draft-repository.js";
export type {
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
export { resolveSourceRouting } from "./intake/resolve-source-routing.js";
export { validateSourceEvent } from "./intake/validate-source-event.js";
export type { FetchCanonicalIssueResult } from "./intake/fetch-canonical-issue.js";
export type { EnsureGitHubLinkResult } from "./intake/ensure-github-link.js";
export {
  githubInquiryMarker,
  INQUIRY_ACCEPTED_QUEUE_NAME,
  INTAKE_JOB_QUEUE_NAMES,
} from "./intake/types.js";
export type * from "./intake/types.js";
