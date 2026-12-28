export type ShareScope = "company";

export type GithubTarget = {
  provider: "github";
  repository: string;
};

export type SourceRoutingEntry = {
  spaceKey: string;
  projectKey: string;
  productIds?: string[];
  githubTarget?: GithubTarget;
  /** When true, routing cannot resolve a unique target. */
  ambiguous?: boolean;
};

export type IntakeRuntimeConfig = {
  tenantId: string;
  webhookSecret: string;
  allowlist: SourceRoutingEntry[];
  companyGithubDefault: GithubTarget;
};

export type RawBacklogWebhook = {
  tenantId?: string;
  spaceKey?: string;
  projectKey?: string;
  issueKey?: string;
  eventType?: string;
  notificationId?: string;
  title?: string;
  body?: string;
  createdAt?: string;
};

export type ValidatedSourceEvent = {
  tenantId: string;
  spaceKey: string;
  projectKey: string;
  issueKey: string;
  eventType: string;
  notificationId?: string;
  title: string;
  body: string;
  createdAt?: string;
};

export type ResolvedRouting = {
  productIds: string[];
  githubTarget: GithubTarget;
  routingKey: string;
};

export type SourceEventRecord = {
  sourceEventKey: string;
  receiptId: string;
  correlationId: string;
  tenantId: string;
  spaceKey: string;
  projectKey: string;
  issueKey: string;
  eventType: string;
  productIds: string[];
  shareScope: ShareScope;
  githubTarget: GithubTarget;
  state: "accepted" | "processed";
  createdAt: string;
};

export type IntakeJobState =
  | "queued"
  | "claimed"
  | "succeeded"
  | "retry_wait"
  | "poison"
  | "cancelled";

export type IntakeJobType = "fetch-canonical-issue" | "ensure-github-link";

export type JobTransportState = "pending" | "delivered";

export type IntakeJobRecord = {
  jobId: string;
  idempotencyKey: string;
  type: IntakeJobType;
  sourceEventKey: string;
  inquiryId?: string;
  state: IntakeJobState;
  attempts: number;
  version: number;
  leaseOwner?: string;
  leaseUntil?: string;
  nextAttemptAt?: string;
  transportState: JobTransportState;
  transportLeaseOwner?: string;
  transportLeaseUntil?: string;
  lastErrorCategory?: string;
  createdAt: string;
  updatedAt: string;
};

export type ExternalLinkState =
  | "not_started"
  | "creating"
  | "reconciliation_required"
  | "linked"
  | "failed";

export type ExternalLinkRecord = {
  linkId: string;
  naturalKey: string;
  inquiryId: string;
  provider: "github";
  repository: string;
  state: ExternalLinkState;
  marker: string;
  externalNumber: number | null;
  externalUrl: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type InquiryClassificationStatus = "pending" | "classified" | "failed";

export type InquiryLabelConfirmationStatus =
  | "none"
  | "proposed"
  | "confirmed";

export type InquiryLifecycleState =
  | "classification_pending"
  | "classified"
  | "labels_confirmed"
  | "classification_failed";

export type InquiryLabelAssignment = {
  labelId: string;
  labelKey: string;
  confidence: number;
};

export type InquiryRecord = {
  inquiryId: string;
  tenantId: string;
  spaceKey: string;
  projectKey: string;
  issueKey: string;
  naturalKey: string;
  productIds: string[];
  shareScope: ShareScope;
  githubTarget: GithubTarget;
  title: string;
  body: string;
  sourceUrl: string;
  createdBy: string | null;
  sourceCreatedAt: string | null;
  classificationStatus: InquiryClassificationStatus;
  labelConfirmationStatus: InquiryLabelConfirmationStatus;
  state: InquiryLifecycleState;
  labels: InquiryLabelAssignment[];
  schemaVersion: "InquiryAccepted.v1";
  createdAt: string;
  updatedAt?: string;
};

export type OutboxEventRecord = {
  outboxId: string;
  eventType: "InquiryAccepted.v1";
  aggregateId: string;
  payload: InquiryAcceptedV1;
  state: "pending" | "delivered";
  version: number;
  leaseOwner?: string;
  leaseUntil?: string;
  createdAt: string;
};

export type InquiryAcceptedV1 = {
  schemaVersion: "InquiryAccepted.v1";
  eventId: string;
  occurredAt: string;
  correlationId: string;
  inquiryId: string;
  tenantId: string;
  productIds: string[];
  shareScope: ShareScope;
  source: {
    type: "backlog";
    spaceKey: string;
    projectKey: string;
    issueKey: string;
    sourceUrl: string;
  };
  github: {
    target: GithubTarget;
  };
  title: string;
  body: string;
  createdAt: string | null;
  createdBy: string | null;
  classificationStatus: "pending";
};

export type CanonicalIssue = {
  tenantId: string;
  spaceKey: string;
  projectKey: string;
  issueKey: string;
  title: string;
  body: string;
  createdAt?: string | null;
  createdBy?: string | null;
  sourceUrl: string;
};

export type TransitionRecord = {
  transitionId: string;
  objectType: "SourceEvent" | "IntakeJob" | "Inquiry" | "ExternalLink";
  objectId: string;
  from: string;
  to: string;
  actor: string;
  correlationId: string;
  createdAt: string;
};

export type IntakeRejectCategory =
  | "invalid_input"
  | "unauthorized_source"
  | "ambiguous_routing"
  | "transient_dependency";

export type WorkerFailureCategory =
  | "transient_dependency"
  | "source_not_found"
  | "permanent_dependency"
  | "conflict"
  | "source_throttled"
  | "destination_throttled"
  | "unknown_outcome";

export type IntakeReceipt =
  | {
      kind: "accepted";
      httpStatus: 202;
      receiptId: string;
      correlationId: string;
      status: "accepted";
      productIds: string[];
      shareScope: ShareScope;
      githubTarget: GithubTarget;
      sourceEventKey: string;
    }
  | {
      kind: "duplicate";
      httpStatus: 202;
      receiptId: string;
      correlationId: string;
      status: "duplicate";
      productIds: string[];
      shareScope: ShareScope;
      githubTarget: GithubTarget;
      sourceEventKey: string;
    }
  | {
      kind: "rejected";
      httpStatus: 400 | 401 | 403 | 409;
      category: IntakeRejectCategory;
      message: string;
    }
  | {
      kind: "unavailable";
      httpStatus: 503;
      category: "transient_dependency";
      message: string;
    };

export type IntakeRepository = {
  acceptAtomic(input: {
    event: ValidatedSourceEvent;
    routing: ResolvedRouting;
    sourceEventKey: string;
    correlationId: string;
    now: string;
  }): Promise<
    | { outcome: "created"; record: SourceEventRecord; job: IntakeJobRecord }
    | { outcome: "duplicate"; record: SourceEventRecord }
  >;
};

export type IntakeWorkerRepository = {
  getJob(jobId: string): Promise<IntakeJobRecord | null>;
  getSourceEvent(sourceEventKey: string): Promise<SourceEventRecord | null>;
  getInquiry(inquiryId: string): Promise<InquiryRecord | null>;
  listInquiries(input: {
    tenantId: string;
    productId?: string;
  }): Promise<InquiryRecord[]>;
  listJobsByInquiryIds(inquiryIds: string[]): Promise<IntakeJobRecord[]>;
  retryPoisonJob(input: {
    jobId: string;
    actor: string;
    correlationId: string;
    now: string;
  }): Promise<
    | { outcome: "retried"; job: IntakeJobRecord }
    | { outcome: "not_poison"; job: IntakeJobRecord }
    | { outcome: "not_found" }
  >;
  cancelPoisonJob(input: {
    jobId: string;
    actor: string;
    correlationId: string;
    now: string;
  }): Promise<
    | { outcome: "cancelled"; job: IntakeJobRecord }
    | { outcome: "not_poison"; job: IntakeJobRecord }
    | { outcome: "not_found" }
  >;
  getExternalLinkByInquiry(inquiryId: string): Promise<ExternalLinkRecord | null>;
  /** Keyed by inquiryId; inquiries without a link are absent. */
  listExternalLinksByInquiryIds(
    inquiryIds: string[],
  ): Promise<Map<string, ExternalLinkRecord>>;
  claimJob(input: {
    jobId: string;
    workerId: string;
    now: string;
    leaseMs: number;
  }): Promise<
    | { outcome: "claimed"; job: IntakeJobRecord }
    | { outcome: "lost"; job: IntakeJobRecord | null }
  >;
  resolveInquiryAtomic(input: {
    sourceEvent: SourceEventRecord;
    canonical: CanonicalIssue;
    correlationId: string;
    now: string;
  }): Promise<
    | { outcome: "created"; inquiry: InquiryRecord; outbox: OutboxEventRecord }
    | { outcome: "existing"; inquiry: InquiryRecord; outbox: OutboxEventRecord }
  >;
  /**
   * Stores inquiries without GitHub jobs and without asking for labels.
   * Leaves known ones untouched and returns how many are new.
   */
  importInquiries(input: {
    inquiries: Array<Pick<
      InquiryRecord,
      | "tenantId"
      | "spaceKey"
      | "projectKey"
      | "issueKey"
      | "productIds"
      | "githubTarget"
      | "title"
      | "body"
    >>;
    actor: string;
    now: string;
  }): Promise<number>;
  /**
   * Asks the worker to label inquiries that never were. An inquiry that was
   * already queued once is skipped. Returns how many were queued.
   */
  queueClassification(input: {
    inquiryIds: string[];
    correlationId: string;
    now: string;
  }): Promise<number>;
  prepareExternalLinkCreating(input: {
    inquiry: InquiryRecord;
    marker: string;
    correlationId: string;
    now: string;
  }): Promise<
    | { outcome: "prepared"; link: ExternalLinkRecord }
    | { outcome: "already_linked"; link: ExternalLinkRecord }
    | { outcome: "reconciling"; link: ExternalLinkRecord }
  >;
  finalizeExternalLink(input: {
    linkId: string;
    version: number;
    externalNumber: number;
    externalUrl: string;
    correlationId: string;
    now: string;
  }): Promise<ExternalLinkRecord | null>;
  markExternalLinkReconciliation(input: {
    linkId: string;
    version: number;
    correlationId: string;
    now: string;
  }): Promise<ExternalLinkRecord | null>;
  completeFetchJob(input: {
    jobId: string;
    version: number;
    now: string;
    correlationId: string;
  }): Promise<IntakeJobRecord | null>;
  failFetchJob(input: {
    jobId: string;
    version: number;
    now: string;
    correlationId: string;
    category: WorkerFailureCategory;
    nextState: "retry_wait" | "poison";
    nextAttemptAt?: string;
  }): Promise<IntakeJobRecord | null>;
  listJobsForTransport(input: {
    now: string;
    limit?: number;
  }): Promise<IntakeJobRecord[]>;
  claimJobsForTransport(input: {
    relayId: string;
    now: string;
    leaseMs: number;
    limit?: number;
  }): Promise<IntakeJobRecord[]>;
  releaseJobTransportLease(input: {
    jobId: string;
    version: number;
    relayId: string;
    now: string;
  }): Promise<IntakeJobRecord | null>;
  markJobTransportDelivered(input: {
    jobId: string;
    version: number;
    now: string;
    relayId?: string;
  }): Promise<IntakeJobRecord | null>;
  claimOutboxEventsForTransport(input: {
    relayId: string;
    now: string;
    leaseMs: number;
    limit?: number;
  }): Promise<OutboxEventRecord[]>;
  releaseOutboxEventLease(input: {
    outboxId: string;
    version: number;
    relayId: string;
    now: string;
  }): Promise<OutboxEventRecord | null>;
  markOutboxEventDelivered(input: {
    outboxId: string;
    version: number;
    now: string;
    relayId?: string;
  }): Promise<OutboxEventRecord | null>;
  applyInquiryClassification(input: {
    inquiryId: string;
    labels: InquiryLabelAssignment[];
    classificationStatus: Exclude<InquiryClassificationStatus, "pending">;
    correlationId: string;
    now: string;
    force?: boolean;
    /** Apply only if the inquiry is unchanged since it was read. */
    expectedUpdatedAt?: string;
  }): Promise<
    | { outcome: "applied"; inquiry: InquiryRecord }
    | { outcome: "already_classified"; inquiry: InquiryRecord }
    | { outcome: "conflict"; inquiry: InquiryRecord }
    | { outcome: "not_found" }
  >;
  confirmInquiryLabels(input: {
    inquiryId: string;
    actor: string;
    labels?: InquiryLabelAssignment[];
    correlationId: string;
    now: string;
  }): Promise<
    /** proposed: the labels just before, which confirming overwrites. */
    | {
        outcome: "confirmed";
        inquiry: InquiryRecord;
        proposed: InquiryLabelAssignment[];
      }
    | { outcome: "already_confirmed"; inquiry: InquiryRecord }
    | { outcome: "not_proposed"; inquiry: InquiryRecord }
    | { outcome: "not_found" }
  >;
};

export type JobQueueMessage = {
  jobId: string;
  jobType: IntakeJobType;
  schemaVersion: "IntakeJobQueue.v1";
};

export type InquiryAcceptedQueueMessage = {
  outboxId: string;
  eventType: "InquiryAccepted.v1";
  schemaVersion: "InquiryAcceptedQueue.v1";
  inquiryId: string;
};

export type QueueTransportMessage = JobQueueMessage | InquiryAcceptedQueueMessage;

export type JobQueueTransport = {
  send(input: {
    queueName: string;
    message: QueueTransportMessage;
    visibilityTimeoutSeconds: number;
  }): Promise<void>;
};

export const INTAKE_JOB_QUEUE_NAMES: Record<IntakeJobType, string> = {
  "fetch-canonical-issue": "alterock-fetch-canonical-issue",
  "ensure-github-link": "alterock-ensure-github-link",
};

export const INQUIRY_ACCEPTED_QUEUE_NAME = "alterock-classify";

export type BacklogIssueReader = {
  fetchCanonicalIssue(input: {
    tenantId: string;
    spaceKey: string;
    projectKey: string;
    issueKey: string;
  }): Promise<CanonicalIssue>;
};

export type GitHubIssueRef = {
  number: number;
  url: string;
};

export type GitHubIssueWriter = {
  findByMarker(input: {
    repository: string;
    marker: string;
  }): Promise<GitHubIssueRef | null>;
  createIssue(input: {
    repository: string;
    title: string;
    body: string;
    marker: string;
  }): Promise<GitHubIssueRef>;
};

export function githubInquiryMarker(inquiryId: string): string {
  return `<!-- alterock:inquiry:${inquiryId} -->`;
}
