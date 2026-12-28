import { z } from "zod";

export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.string(),
  tenantId: z.string(),
  vectorSearchEnabled: z.boolean(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const BacklogWebhookSchema = z.object({
  tenantId: z.string().min(1).optional(),
  spaceKey: z.string().min(1),
  projectKey: z.string().min(1),
  issueKey: z.string().min(1),
  eventType: z.string().min(1).default("issue.created"),
  notificationId: z.string().min(1).optional(),
  title: z.string().min(1),
  body: z.string().default(""),
  createdAt: z.string().optional(),
});

export type BacklogWebhookInput = z.infer<typeof BacklogWebhookSchema>;

/** @deprecated Prefer BacklogWebhookSchema /webhooks/backlog */
export const IngestWebhookSchema = z.object({
  tenantId: z.string().min(1).default("alterbooth"),
  backlogProject: z.string().min(1),
  backlogIssueKey: z.string().min(1),
  title: z.string().min(1),
  body: z.string().default(""),
  sourceEventId: z.string().optional(),
});

export type IngestWebhookInput = z.infer<typeof IngestWebhookSchema>;

/** @deprecated Prefer DecideAnswerDraftReviewRequestSchema */
export const ApproveDraftSchema = z.object({
  inquiryId: z.string().uuid(),
  draftId: z.string().uuid(),
  approverId: z.string().min(1),
});

export type ApproveDraftInput = z.infer<typeof ApproveDraftSchema>;

export const AnswerDraftSegmentSchema = z.object({
  segmentId: z.string().min(1),
  kind: z.enum(["fact", "inference", "missing"]),
  text: z.string().min(1),
  citationDocumentIds: z.array(z.string().min(1)).default([]),
});

export type AnswerDraftSegmentDto = z.infer<typeof AnswerDraftSegmentSchema>;

/** The same codes as REVIEW_REASONS in the domain. */
export const ReviewReasonSchema = z.enum([
  "unsupported",
  "off_question",
  "amount",
  "should_ask",
  "wording",
  "lacking_material",
]);

export const AnswerDraftViewSchema = z.object({
  draftId: z.string().min(1),
  inquiryId: z.string().min(1),
  tenantId: z.string().min(1),
  status: z.enum(["draft", "in_review", "approved", "rejected"]),
  title: z.string(),
  segments: z.array(AnswerDraftSegmentSchema),
  searchCriteriaLabelKeys: z.array(z.string()),
  createdBy: z.string(),
  updatedBy: z.string(),
  decidedBy: z.string().optional(),
  decisionNote: z.string().optional(),
  decisionReason: ReviewReasonSchema.optional(),
  composerMode: z.enum(["mock", "azure_openai"]).optional(),
  promptVersion: z.string().optional(),
  modelDeployment: z.string().optional(),
  /** The lessons the AI wrote it with. */
  lessonIds: z.array(z.string().min(1)).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type AnswerDraftView = z.infer<typeof AnswerDraftViewSchema>;

export const GenerateAnswerDraftRequestSchema = z.object({
  actor: z.string().min(1),
  homeId: z.string().min(1).optional(),
  limit: z.number().int().positive().max(100).optional(),
});

export type GenerateAnswerDraftRequest = z.infer<
  typeof GenerateAnswerDraftRequestSchema
>;

export const GenerateAnswerDraftResponseSchema = z.object({
  status: z.enum(["generated", "updated"]),
  created: z.boolean(),
  draft: AnswerDraftViewSchema,
});

export type GenerateAnswerDraftResponse = z.infer<
  typeof GenerateAnswerDraftResponseSchema
>;

export const EditAnswerDraftRequestSchema = z
  .object({
    actor: z.string().min(1),
    title: z.string().min(1).optional(),
    segments: z.array(AnswerDraftSegmentSchema).min(1).optional(),
    expectedUpdatedAt: z.string().min(1).optional(),
  })
  .refine((value) => value.title !== undefined || value.segments !== undefined, {
    message: "title or segments is required",
  });

export type EditAnswerDraftRequest = z.infer<typeof EditAnswerDraftRequestSchema>;

export const EditAnswerDraftResponseSchema = z.object({
  status: z.literal("edited"),
  draft: AnswerDraftViewSchema,
});

export type EditAnswerDraftResponse = z.infer<typeof EditAnswerDraftResponseSchema>;

export const SubmitAnswerDraftRequestSchema = z.object({
  actor: z.string().min(1),
});

export type SubmitAnswerDraftRequest = z.infer<
  typeof SubmitAnswerDraftRequestSchema
>;

export const SubmitAnswerDraftResponseSchema = z.object({
  status: z.enum(["submitted", "already_submitted"]),
  draft: AnswerDraftViewSchema,
});

export type SubmitAnswerDraftResponse = z.infer<
  typeof SubmitAnswerDraftResponseSchema
>;

export const DecideAnswerDraftReviewRequestSchema = z.object({
  actor: z.string().min(1),
  decision: z.enum(["approve", "reject"]),
  note: z.string().optional(),
  reason: ReviewReasonSchema.optional(),
  expectedUpdatedAt: z.string().min(1).optional(),
});

export type DecideAnswerDraftReviewRequest = z.infer<
  typeof DecideAnswerDraftReviewRequestSchema
>;

export const DecideAnswerDraftReviewResponseSchema = z.object({
  status: z.enum([
    "approved",
    "rejected",
    "already_approved",
    "already_rejected",
  ]),
  draft: AnswerDraftViewSchema,
  /** Present on approval. "failed" leaves the approval in place; retry via promote-knowledge. */
  knowledge: z
    .object({
      status: z.enum(["promoted", "failed"]),
      message: z.string().optional(),
    })
    .optional(),
});

export type DecideAnswerDraftReviewResponse = z.infer<
  typeof DecideAnswerDraftReviewResponseSchema
>;

export const ReopenAnswerDraftRequestSchema = z.object({
  actor: z.string().min(1),
});

export const ReopenAnswerDraftResponseSchema = z.object({
  status: z.enum(["reopened", "already_open"]),
  draft: AnswerDraftViewSchema,
});

export type ReopenAnswerDraftResponse = z.infer<
  typeof ReopenAnswerDraftResponseSchema
>;

export const ReviewCommentViewSchema = z.object({
  commentId: z.string().min(1),
  inquiryId: z.string().min(1),
  draftId: z.string().min(1),
  actor: z.string().min(1),
  verdict: z.enum(["good", "needs_fix"]).optional(),
  reason: ReviewReasonSchema.optional(),
  body: z.string(),
  createdAt: z.string().min(1),
});

export type ReviewCommentView = z.infer<typeof ReviewCommentViewSchema>;

export const AddReviewCommentRequestSchema = z
  .object({
    actor: z.string().min(1),
    /** Client-generated; resending the same id does not post twice. */
    commentId: z.string().uuid().optional(),
    body: z.string().max(4000).default(""),
    verdict: z.enum(["good", "needs_fix"]).optional(),
    reason: ReviewReasonSchema.optional(),
  })
  .refine((value) => value.body.trim() || value.verdict, {
    message: "body or verdict is required",
  });

export const ListReviewCommentsResponseSchema = z.object({
  inquiryId: z.string().min(1),
  comments: z.array(ReviewCommentViewSchema),
});

export type ListReviewCommentsResponse = z.infer<
  typeof ListReviewCommentsResponseSchema
>;

export const LessonStatusSchema = z.enum(["adopted", "stopped"]);

const LessonTextSchema = z.object({
  situation: z.enum(["always", "product", "tool", "both", "vague"]),
  title: z.string().trim().min(1).max(60),
  text: z.string().trim().min(1).max(600),
});

export const AnswerLessonSchema = LessonTextSchema.extend({
  lessonId: z.string().min(1).max(100),
});

const LessonPointsSchema = z.object({ before: z.number(), after: z.number() });

export const LessonsResponseSchema = z.object({
  lessons: z.array(
    AnswerLessonSchema.extend({
      status: z.enum(["adopted", "stopped", "candidate"]),
      decision: z
        .object({
          decisionId: z.string().min(1),
          actor: z.string().min(1),
          decidedAt: z.string().min(1),
        })
        .optional(),
      /** Absent on lessons that came with the program. */
      added: z
        .object({
          source: z.enum(["operation", "person", "import"]),
          createdBy: z.string().min(1),
          createdAt: z.string().min(1),
          test: z
            .object({
              model: z.string().min(1),
              runs: z.number(),
              questions: z.number(),
              points: LessonPointsSchema,
              testedAt: z.string().min(1),
              /** False once the other lessons or the model changed. */
              current: z.boolean(),
            })
            .optional(),
        })
        .optional(),
    }),
  ),
});

export type LessonsResponse = z.infer<typeof LessonsResponseSchema>;

export const AddLessonRequestSchema = LessonTextSchema;

export const ProductDataFindingSchema = z.object({
  kind: z.enum(["url", "email", "name", "code", "copied"]),
  found: z.string(),
});

/** Answer to asking the AI for candidates, and to a file being taken in. */
export const AddedLessonsResponseSchema = LessonsResponseSchema.extend({
  added: z.number().int(),
  known: z.number().int(),
  refused: z.array(
    z.object({
      title: z.string(),
      findings: z.array(ProductDataFindingSchema),
    }),
  ),
});

export type AddedLessonsResponse = z.infer<typeof AddedLessonsResponseSchema>;

/** Codes and counts only. strict: anything else is an error, not a leak. */
export const OperationSummaryResponseSchema = z
  .object({
    patterns: z.array(
      z
        .object({
          subject: z.enum(["product", "tool", "both"]),
          vague: z.boolean(),
          saidMissing: z.boolean(),
          hadEvidence: z.boolean(),
          problem: z.enum([
            "unsupported",
            "off_question",
            "amount",
            "should_ask",
            "wording",
            "rewritten",
          ]),
          inquiries: z.number().int(),
        })
        .strict(),
    ),
    lessons: z.array(
      z
        .object({
          lessonId: z.string().min(1),
          approved: z.number().int(),
          rejected: z.number().int(),
        })
        .strict(),
    ),
  })
  .strict();

export type OperationSummaryResponse = z.infer<
  typeof OperationSummaryResponseSchema
>;

/** Counts only. strict: anything else is an error, not a leak. */
export const LabelSuggestionSummarySchema = z
  .object({
    confirmed: z.number().int(),
    added: z.number().int(),
    addedSuggested: z.number().int(),
    lackingReplies: z.number().int(),
    needless: z.number().int(),
    verdict: z.enum(["waiting", "passed", "failed"]),
  })
  .strict();

export type LabelSuggestionSummary = z.infer<typeof LabelSuggestionSummarySchema>;

/** The part of a result file of packages/evaluation that counts. */
export const LessonTestRequestSchema = z.object({
  runs: z.number().int(),
  complete: z.boolean(),
  deployment: z.object({ A: z.string(), B: z.string() }),
  lessons: z.object({
    A: z.array(AnswerLessonSchema),
    B: z.array(AnswerLessonSchema),
  }),
  comparison: z.object({
    verdict: z.enum(["better", "no_difference", "worse", "invalid"]),
    target: z.object({
      questions: z.number(),
      points: z.object({ A: z.number(), B: z.number() }),
    }),
  }),
});

export const LessonTrialResponseSchema = z.object({
  A: z.array(AnswerLessonSchema),
  B: z.array(AnswerLessonSchema),
});

export const LessonFileSchema = z.object({
  format: z.literal("alterock-lessons@1"),
  lessons: z
    .array(
      AnswerLessonSchema.extend({
        test: z.object({
          model: z.string(),
          runs: z.number(),
          questions: z.number(),
          points: LessonPointsSchema,
        }),
      }),
    )
    .max(50),
});

export const DecideLessonRequestSchema = z.object({
  status: LessonStatusSchema,
  /** The decision on screen, so that two people do not undo each other. */
  previousDecisionId: z.string().min(1).optional(),
});

export const ProductToolsResponseSchema = z.object({
  search: z.enum(["read", "not_allowed", "unreadable"]),
  tools: z.array(
    z.object({
      toolId: z.string().min(1),
      name: z.string().min(1),
      foundIn: z.string().optional(),
      pages: z.array(
        z.object({
          title: z.string().min(1),
          url: z.string().url(),
          registered: z.boolean(),
        }),
      ),
    }),
  ),
});

export type ProductToolsResponse = z.infer<typeof ProductToolsResponseSchema>;

export const ListDraftHistoryResponseSchema = z.object({
  inquiryId: z.string().min(1),
  records: z.array(
    z.object({
      recordId: z.string().min(1),
      kind: z.enum(["generated", "replaced", "decided", "reopened"]),
      actor: z.string().min(1),
      recordedAt: z.string().min(1),
      draft: AnswerDraftViewSchema,
    }),
  ),
});

export type ListDraftHistoryResponse = z.infer<
  typeof ListDraftHistoryResponseSchema
>;

export const AnswerReflectionViewSchema = z.object({
  reflectionId: z.string().min(1),
  naturalKey: z.string().min(1),
  draftId: z.string().min(1),
  inquiryId: z.string().min(1),
  tenantId: z.string().min(1),
  target: z.enum(["backlog", "github"]),
  status: z.enum(["succeeded", "failed"]),
  body: z.string(),
  actor: z.string(),
  externalCommentId: z.string().optional(),
  lastError: z.string().optional(),
  attemptCount: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type AnswerReflectionView = z.infer<typeof AnswerReflectionViewSchema>;

export const ReflectAnswerDraftRequestSchema = z.object({
  actor: z.string().min(1),
});

export type ReflectAnswerDraftRequest = z.infer<
  typeof ReflectAnswerDraftRequestSchema
>;

export const ReflectAnswerDraftResponseSchema = z.object({
  status: z.enum(["reflected", "already_reflected", "failed"]),
  created: z.boolean().optional(),
  reflection: AnswerReflectionViewSchema,
});

export type ReflectAnswerDraftResponse = z.infer<
  typeof ReflectAnswerDraftResponseSchema
>;

export const IntakeReceiptResponseSchema = z.object({
  receiptId: z.string().uuid().optional(),
  correlationId: z.string().optional(),
  status: z.enum(["accepted", "duplicate"]).optional(),
  productIds: z.array(z.string()).optional(),
  shareScope: z.literal("company").optional(),
  githubTarget: z
    .object({
      provider: z.literal("github"),
      repository: z.string(),
    })
    .optional(),
  error: z.string().optional(),
  category: z.string().optional(),
  message: z.string().optional(),
});

export type IntakeReceiptResponse = z.infer<typeof IntakeReceiptResponseSchema>;

export const InquiryLabelAssignmentSchema = z.object({
  labelId: z.string().min(1),
  labelKey: z.string().min(1),
  confidence: z.number(),
});

export type InquiryLabelAssignmentDto = z.infer<typeof InquiryLabelAssignmentSchema>;

export const ConfirmLabelsRequestSchema = z.object({
  actor: z.string().min(1),
  labels: z.array(InquiryLabelAssignmentSchema).optional(),
  correlationId: z.string().min(1).optional(),
});

export type ConfirmLabelsRequest = z.infer<typeof ConfirmLabelsRequestSchema>;

export const InquiryLabelsViewSchema = z.object({
  inquiryId: z.string().min(1),
  tenantId: z.string().min(1),
  issueKey: z.string().min(1),
  title: z.string(),
  body: z.string(),
  classificationStatus: z.enum(["pending", "classified", "failed"]),
  labelConfirmationStatus: z.enum(["none", "proposed", "confirmed"]),
  state: z.string().min(1),
  labels: z.array(
    /** The name people read; the key when the label no longer has one. */
    InquiryLabelAssignmentSchema.extend({ displayName: z.string().min(1) }),
  ),
  /** Labels of the product that a person can add. Only before confirming. */
  otherLabels: z
    .array(
      z.object({
        labelId: z.string().min(1),
        labelKey: z.string().min(1),
        displayName: z.string().min(1),
      }),
    )
    .optional(),
});

export type InquiryLabelsView = z.infer<typeof InquiryLabelsViewSchema>;

export const ConfirmLabelsResponseSchema = z.object({
  status: z.enum(["confirmed", "already_confirmed"]),
  revised: z.boolean().optional(),
  inquiry: InquiryLabelsViewSchema,
});

export type ConfirmLabelsResponse = z.infer<typeof ConfirmLabelsResponseSchema>;

export const KnowledgeDocumentSourceInputSchema = z.object({
  type: z.enum(["manual", "backlog", "github", "wiki"]),
  externalId: z.string().min(1),
  url: z.string().optional(),
  title: z.string().optional(),
});

export const KnowledgeDocumentSourceViewSchema = z.object({
  type: z.enum(["manual", "backlog", "github", "wiki", "generated", "web"]),
  externalId: z.string().optional(),
  url: z.string().optional(),
  title: z.string().optional(),
});

export const IndexKnowledgeDocumentRequestSchema = z.object({
  tenantId: z.string().min(1).optional(),
  homeId: z.string().min(1).default("_company"),
  generationId: z.string().min(1).optional(),
  title: z.string().min(1),
  body: z.string().default(""),
  labelKeys: z.array(z.string().min(1)).min(1),
  shareScope: z.literal("company").optional(),
  sensitivity: z.enum(["internal", "confidential"]).optional(),
  source: KnowledgeDocumentSourceInputSchema,
});

export type IndexKnowledgeDocumentRequest = z.infer<
  typeof IndexKnowledgeDocumentRequestSchema
>;

export const KnowledgeDocumentViewSchema = z.object({
  documentId: z.string().min(1),
  naturalKey: z.string().min(1),
  tenantId: z.string().min(1),
  homeId: z.string().min(1),
  generationId: z.string().min(1),
  title: z.string(),
  labelKeys: z.array(z.string()),
  shareScope: z.literal("company"),
  source: KnowledgeDocumentSourceViewSchema,
});

export type KnowledgeDocumentView = z.infer<typeof KnowledgeDocumentViewSchema>;

/** Documents people or approved answers added, shown so they can be deleted. */
export const RegisteredDocumentsResponseSchema = z.object({
  documents: z.array(
    z.object({
      documentId: z.string().min(1),
      title: z.string(),
      body: z.string(),
      labels: z.array(z.string()),
      sourceType: z.enum(["manual", "backlog", "github", "wiki", "web"]),
      /** Where a registered page came from. */
      url: z.string().optional(),
      /** False for a copy of a file that may no longer be read: no answer uses it. */
      usable: z.boolean(),
      updatedAt: z.string(),
    }),
  ),
});

export type RegisteredDocumentsResponse = z.infer<
  typeof RegisteredDocumentsResponseSchema
>;

/** Questions the material could not answer in full. */
export const AnswerGapsResponseSchema = z.object({
  gaps: z.array(
    z.object({
      inquiryId: z.string().min(1),
      issueKey: z.string(),
      title: z.string(),
      missing: z.array(z.string()).min(1),
    }),
  ),
});

export type AnswerGapsResponse = z.infer<typeof AnswerGapsResponseSchema>;

export const RegisterReferenceRequestSchema = z.object({
  tenantId: z.string().min(1).optional(),
  homeId: z.string().min(1).default("_company"),
  url: z.string().trim().min(1).max(2000),
});

export const DeleteRegisteredDocumentRequestSchema = z.object({
  /** `updatedAt` as it was shown. */
  expectedUpdatedAt: z.string().min(1),
});

export const IndexKnowledgeDocumentResponseSchema = z.object({
  status: z.enum(["created", "updated"]),
  document: KnowledgeDocumentViewSchema,
});

export type IndexKnowledgeDocumentResponse = z.infer<
  typeof IndexKnowledgeDocumentResponseSchema
>;

export const SearchByLabelsRequestSchema = z.object({
  tenantId: z.string().min(1).optional(),
  homeId: z.string().min(1).optional(),
  generationId: z.string().min(1).optional(),
  labelKeys: z.array(z.string().min(1)).min(1),
  limit: z.number().int().positive().max(100).optional(),
});

export type SearchByLabelsRequest = z.infer<typeof SearchByLabelsRequestSchema>;

export const LabelSearchHitViewSchema = z.object({
  documentId: z.string().min(1),
  title: z.string(),
  matchedLabels: z.array(z.string()),
  score: z.number(),
  citation: z.object({
    documentId: z.string().min(1),
    title: z.string(),
    source: KnowledgeDocumentSourceViewSchema,
    excerpt: z.string(),
  }),
  shareBasis: z.object({
    scope: z.literal("company"),
    reason: z.literal("company_share_default"),
  }),
});

export const SearchByLabelsResponseSchema = z.object({
  criteria: z.object({
    mode: z.literal("label_any"),
    tenantId: z.string(),
    homeId: z.string().optional(),
    generationId: z.string().min(1),
    labelKeys: z.array(z.string()),
    limit: z.number(),
  }),
  hits: z.array(LabelSearchHitViewSchema),
});

export type SearchByLabelsResponse = z.infer<typeof SearchByLabelsResponseSchema>;

export const AuditRecordViewSchema = z.object({
  auditId: z.string().min(1),
  tenantId: z.string().min(1),
  inquiryId: z.string().min(1),
  correlationId: z.string().min(1),
  category: z.enum(["state", "decision", "side_effect", "failure", "retry"]),
  action: z.string().min(1),
  actor: z.string().min(1),
  objectType: z.string().min(1),
  objectId: z.string().min(1),
  productIds: z.array(z.string()),
  fromState: z.string().optional(),
  toState: z.string().optional(),
  detail: z.record(z.string(), z.unknown()).optional(),
  createdAt: z.string().min(1),
});

export const ListAuditRecordsResponseSchema = z.object({
  inquiryId: z.string().min(1),
  productId: z.string().min(1).optional(),
  records: z.array(AuditRecordViewSchema),
});

export type AuditRecordView = z.infer<typeof AuditRecordViewSchema>;
export type ListAuditRecordsResponse = z.infer<typeof ListAuditRecordsResponseSchema>;

export const OperationsJobViewSchema = z.object({
  jobId: z.string().min(1),
  type: z.enum(["fetch-canonical-issue", "ensure-github-link"]),
  state: z.enum([
    "queued",
    "claimed",
    "succeeded",
    "retry_wait",
    "poison",
    "cancelled",
  ]),
  attempts: z.number().int().nonnegative(),
  lastErrorCategory: z.string().optional(),
  nextAttemptAt: z.string().optional(),
});

export const OperationsInquiryRowSchema = z.object({
  inquiryId: z.string().min(1),
  tenantId: z.string().min(1),
  issueKey: z.string().min(1),
  title: z.string(),
  state: z.string().min(1),
  classificationStatus: z.enum(["pending", "classified", "failed"]),
  labelConfirmationStatus: z.enum(["none", "proposed", "confirmed"]),
  productIds: z.array(z.string()),
  attention: z.enum(["none", "stuck", "failed"]),
  answer: z
    .object({
      draftId: z.string().min(1),
      status: z.enum(["draft", "in_review", "approved", "rejected"]),
      excerpt: z.string(),
      citationCount: z.number().int().nonnegative(),
      decidedBy: z.string().optional(),
      updatedAt: z.string(),
    })
    .optional(),
  commentCount: z.number().int().nonnegative(),
  jobs: z.array(OperationsJobViewSchema),
  createdAt: z.string().min(1),
  updatedAt: z.string().optional(),
});

export const ListOperationsInquiriesResponseSchema = z.object({
  tenantId: z.string().min(1),
  productId: z.string().min(1).optional(),
  focus: z.enum(["all", "attention"]),
  rows: z.array(OperationsInquiryRowSchema),
  /** "mock": approved answers are not really posted to Backlog. */
  backlogReplyMode: z.enum(["mock", "live"]).optional(),
  /** Lets the screen measure update delay without trusting the PC clock. */
  serverTime: z.string().optional(),
});

export const RetryPoisonJobRequestSchema = z.object({
  /** Optional C1 override; server fills C2 service operator when omitted. */
  actor: z.string().min(1).optional(),
  correlationId: z.string().min(1).optional(),
});

export const RetryPoisonJobResponseSchema = z.object({
  status: z.enum(["retried", "not_poison"]),
  job: OperationsJobViewSchema,
});

export const CancelPoisonJobRequestSchema = RetryPoisonJobRequestSchema;

export const CancelPoisonJobResponseSchema = z.object({
  status: z.enum(["cancelled", "not_poison"]),
  job: OperationsJobViewSchema,
});

export type OperationsInquiryRowView = z.infer<typeof OperationsInquiryRowSchema>;
export type ListOperationsInquiriesResponse = z.infer<
  typeof ListOperationsInquiriesResponseSchema
>;
export type RetryPoisonJobResponse = z.infer<typeof RetryPoisonJobResponseSchema>;
export type CancelPoisonJobResponse = z.infer<typeof CancelPoisonJobResponseSchema>;

export const CatalogTenantViewSchema = z.object({
  tenantId: z.string().min(1),
  displayName: z.string().min(1),
  kind: z.enum(["production", "debug"]),
  status: z.enum(["active", "disabled"]),
});

export const CatalogProductViewSchema = z.object({
  productId: z.string().min(1),
  tenantId: z.string().min(1),
  displayName: z.string().min(1),
  status: z.enum(["active", "disabled"]),
  githubRepository: z.string().min(1).optional(),
});

export const CatalogBacklogAllowViewSchema = z.object({
  allowId: z.string().min(1),
  tenantId: z.string().min(1),
  spaceKey: z.string().min(1),
  projectKey: z.string().min(1),
  productIds: z.array(z.string()),
  githubRepository: z.string().min(1).optional(),
  status: z.enum(["active", "disabled"]),
});

export const CatalogCredentialRefViewSchema = z.object({
  credentialRefId: z.string().min(1),
  tenantId: z.string().min(1),
  kind: z.enum([
    "backlog_api_key",
    "backlog_webhook_secret",
    "github_pat",
    "azure_openai_key",
  ]),
  kvSecretName: z.string().min(1),
  status: z.enum(["active", "disabled"]),
});

export const GetCatalogResponseSchema = z.object({
  catalogId: z.string().min(1),
  defaultTenantId: z.string().min(1),
  tenants: z.array(CatalogTenantViewSchema),
  products: z.array(CatalogProductViewSchema),
  backlogProjectAllows: z.array(CatalogBacklogAllowViewSchema).default([]),
  connectorCredentialRefs: z.array(CatalogCredentialRefViewSchema).default([]),
});

export const RegisterProductRequestSchema = z.object({
  tenantId: z.string().min(1),
  productId: z.string().min(1),
  displayName: z.string().min(1),
  githubRepository: z.string().min(1).optional(),
  actor: z.string().min(1).optional(),
});

export const RegisterProductResponseSchema = z.object({
  status: z.enum(["created", "updated"]),
  product: CatalogProductViewSchema,
  actor: z.string().min(1),
});

export const RegisterBacklogAllowRequestSchema = z.object({
  tenantId: z.string().min(1),
  spaceKey: z.string().min(1),
  projectKey: z.string().min(1),
  productIds: z.array(z.string()).optional(),
  githubRepository: z.string().min(1).optional(),
  actor: z.string().min(1).optional(),
});

export const RegisterBacklogAllowResponseSchema = z.object({
  status: z.enum(["created", "updated"]),
  allow: CatalogBacklogAllowViewSchema,
  actor: z.string().min(1),
});

export const RegisterCredentialRefRequestSchema = z.object({
  tenantId: z.string().min(1),
  kind: z.enum([
    "backlog_api_key",
    "backlog_webhook_secret",
    "github_pat",
    "azure_openai_key",
  ]),
  kvSecretName: z.string().min(1),
  actor: z.string().min(1).optional(),
});

export const RegisterCredentialRefResponseSchema = z.object({
  status: z.enum(["created", "updated"]),
  credentialRef: CatalogCredentialRefViewSchema,
  actor: z.string().min(1),
});

export type CatalogTenantView = z.infer<typeof CatalogTenantViewSchema>;
export type CatalogProductView = z.infer<typeof CatalogProductViewSchema>;
export type CatalogBacklogAllowView = z.infer<typeof CatalogBacklogAllowViewSchema>;
export type CatalogCredentialRefView = z.infer<
  typeof CatalogCredentialRefViewSchema
>;
export type GetCatalogResponse = z.infer<typeof GetCatalogResponseSchema>;
export type RegisterProductRequest = z.infer<typeof RegisterProductRequestSchema>;
export type RegisterProductResponse = z.infer<
  typeof RegisterProductResponseSchema
>;
export type RegisterBacklogAllowRequest = z.infer<
  typeof RegisterBacklogAllowRequestSchema
>;
export type RegisterBacklogAllowResponse = z.infer<
  typeof RegisterBacklogAllowResponseSchema
>;
export type RegisterCredentialRefRequest = z.infer<
  typeof RegisterCredentialRefRequestSchema
>;
export type RegisterCredentialRefResponse = z.infer<
  typeof RegisterCredentialRefResponseSchema
>;

export const TaxonomyHomeQuerySchema = z.object({
  tenantId: z.string().min(1).optional(),
  homeId: z.string().min(1).default("_company"),
});

export const TaxonomyLabelViewSchema = z.object({
  key: z.string().min(1),
  displayName: z.string(),
  status: z.enum(["active", "deprecated", "merged"]),
  mergedIntoKey: z.string().optional(),
});

export const GetTaxonomyResponseSchema = z.object({
  tenantId: z.string().min(1),
  homeId: z.string().min(1),
  taxonomyVersionId: z.string().min(1),
  version: z.number().int().positive(),
  labels: z.array(TaxonomyLabelViewSchema),
});

export type GetTaxonomyResponse = z.infer<typeof GetTaxonomyResponseSchema>;

export const AddTaxonomyLabelRequestSchema = z.object({
  tenantId: z.string().min(1).optional(),
  homeId: z.string().min(1).default("_company"),
  labelKey: z.string().trim().min(1).max(60),
  displayName: z.string().trim().min(1).max(40),
  aliases: z.array(z.string().trim().min(1).max(60)).max(12).default([]),
});

export const DeprecateTaxonomyLabelRequestSchema = z.object({
  tenantId: z.string().min(1).optional(),
  homeId: z.string().min(1).default("_company"),
  labelKey: z.string().min(1),
});

export const MergeTaxonomyLabelsRequestSchema = z.object({
  tenantId: z.string().min(1).optional(),
  homeId: z.string().min(1).default("_company"),
  fromKey: z.string().min(1),
  intoKey: z.string().min(1),
});

export const EditTaxonomyResponseSchema = z.object({
  status: z.enum(["applied", "already_applied"]),
  taxonomy: GetTaxonomyResponseSchema,
});

export type EditTaxonomyResponse = z.infer<typeof EditTaxonomyResponseSchema>;

const TaxonomyChangeBaseSchema = z.object({
  changeId: z.string().min(1),
  key: z.string().min(1),
  reason: z.string(),
  /** Titles of the inquiries behind the change. */
  examples: z.array(z.string()),
  /** Records that already use the label. */
  impact: z.object({
    inquiries: z.number().int().nonnegative(),
    documents: z.number().int().nonnegative(),
  }),
});

export const TaxonomyChangeViewSchema = z.discriminatedUnion("kind", [
  TaxonomyChangeBaseSchema.extend({
    kind: z.literal("add"),
    displayName: z.string(),
    aliases: z.array(z.string()),
    matchHints: z.array(z.string()),
  }),
  TaxonomyChangeBaseSchema.extend({
    kind: z.literal("alias"),
    aliases: z.array(z.string()),
  }),
  TaxonomyChangeBaseSchema.extend({
    kind: z.literal("merge"),
    intoKey: z.string(),
  }),
  TaxonomyChangeBaseSchema.extend({ kind: z.literal("deprecate") }),
]);

export const TaxonomyProposalResponseSchema = z.object({
  tenantId: z.string().min(1),
  homeId: z.string().min(1),
  inquiryCount: z.number().int().nonnegative(),
  unlabeledCount: z.number().int().nonnegative(),
  proposal: z
    .object({
      proposalId: z.string().min(1),
      state: z.enum(["queued", "running", "ready", "failed", "applied", "dismissed"]),
      /** Inquiries the AI read. */
      inquiryCount: z.number().int().nonnegative(),
      changes: z.array(TaxonomyChangeViewSchema),
      appliedChangeIds: z.array(z.string()),
      model: z.string().optional(),
      error: z.string().optional(),
      createdBy: z.string(),
      createdAt: z.string(),
      decidedBy: z.string().optional(),
    })
    .nullable(),
});

export type TaxonomyProposalResponse = z.infer<typeof TaxonomyProposalResponseSchema>;

export const ApplyTaxonomyProposalRequestSchema = z.object({
  changes: z
    .array(
      z.object({
        changeId: z.string().min(1),
        /** Replaces the suggested name of a new label. */
        displayName: z.string().trim().min(1).max(40).optional(),
      }),
    )
    .min(1),
});

export const ImportInquiriesRequestSchema = TaxonomyHomeQuerySchema.extend({
  items: z
    .array(
      z.object({
        externalId: z.string().trim().min(1).max(60),
        title: z.string().trim().min(1).max(300),
        body: z.string().max(10_000),
        /** Confirmed by a person. Documents may state it as a fact. */
        answer: z.string().trim().min(1).max(10_000).optional(),
      }),
    )
    .min(1)
    .max(200),
});

export const ImportInquiriesResponseSchema = z.object({
  created: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  /** Answers saved, also for inquiries that were already here. */
  answers: z.number().int().nonnegative(),
});

export type ImportInquiriesResponse = z.infer<typeof ImportInquiriesResponseSchema>;

/** Folders end with "/". Nothing else in the repository is read. */
const SourcePathsSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine((path) => !path.startsWith("/") && !path.split("/").includes("..")),
  )
  .max(50);

export const SetSourceAccessRequestSchema = TaxonomyHomeQuerySchema.extend({
  allowed: z.boolean(),
  repository: z.string().trim().max(200).default(""),
  paths: SourcePathsSchema.default([]),
  permission: z.string().trim().max(200).default(""),
});

export const SourceAccessResponseSchema = z.object({
  tenantId: z.string().min(1),
  homeId: z.string().min(1),
  /** Offered as a start. Being the place for issues allows no reading. */
  issueRepository: z.string().optional(),
  /** Null when nobody decided yet, which means no. */
  access: z
    .object({
      allowed: z.boolean(),
      repository: z.string(),
      paths: z.array(z.string()),
      permission: z.string(),
      setBy: z.string(),
      setAt: z.string(),
    })
    .nullable(),
  /** What is kept here with text of files that may not be read now. */
  withdrawn: z.array(
    z.object({
      kind: z.enum(["copy", "label_document"]),
      documentId: z.string().min(1),
      version: z.string().min(1),
      title: z.string(),
      urls: z.array(z.string()),
      /** Titles of deleted received materials. */
      received: z.array(z.string()),
      state: z.string().optional(),
    }),
  ),
});

export const DeleteWithdrawnTextRequestSchema = TaxonomyHomeQuerySchema.extend({
  items: z
    .array(
      z.object({
        kind: z.enum(["copy", "label_document"]),
        documentId: z.string().min(1),
        version: z.string().min(1),
      }),
    )
    .min(1)
    .max(200),
});

export type SourceAccessResponse = z.infer<typeof SourceAccessResponseSchema>;

export const RequestLabelDocumentRequestSchema = TaxonomyHomeQuerySchema.extend({
  labelKey: z.string().min(1),
  include: SourcePathsSchema,
  excludedInquiryIds: z.array(z.string().min(1)).max(500).default([]),
  receivedIds: z.array(z.string().min(1)).max(50).default([]),
});

/** Text the product team handed over. Drafts may quote it; search never finds it. */
export const SaveReceivedMaterialRequestSchema = TaxonomyHomeQuerySchema.extend({
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1),
  givenBy: z.string().trim().min(1).max(200),
  givenOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const ConfirmLabelDocumentRequestSchema = z.object({
  version: z.number().int().positive(),
});

export const PublishLabelDocumentRequestSchema = z.object({
  sections: z
    .array(
      z.object({
        sectionId: z.string().min(1),
        heading: z.string().trim().min(1).max(100),
        body: z.string().trim().min(1).max(1000),
      }),
    )
    .min(1),
  /** Required when a version is published now, so nobody replaces one unseen. */
  replaces: z
    .object({
      documentId: z.string().min(1),
      keepSectionIds: z.array(z.string().min(1)),
    })
    .optional(),
});

export const LabelDocumentsResponseSchema = z.object({
  tenantId: z.string().min(1),
  homeId: z.string().min(1),
  /** The repository that may be read. Absent when reading is not allowed. */
  repository: z.string().optional(),
  include: z.array(z.string()),
  received: z.array(
    z.object({
      materialId: z.string().min(1),
      title: z.string(),
      body: z.string(),
      givenBy: z.string(),
      givenOn: z.string(),
      savedBy: z.string(),
      savedAt: z.string(),
    }),
  ),
  labels: z.array(
    z.object({
      labelKey: z.string().min(1),
      displayName: z.string(),
      questions: z.array(
        z.object({ inquiryId: z.string(), title: z.string(), answered: z.boolean() }),
      ),
      excludedInquiryIds: z.array(z.string()),
      draft: z
        .object({
          documentId: z.string().min(1),
          state: z.enum(["queued", "running", "ready", "failed"]),
          error: z.string().optional(),
          commit: z.string().optional(),
          createdAt: z.string(),
          notes: z.array(z.string()),
          sections: z.array(
            z.object({
              sectionId: z.string().min(1),
              heading: z.string(),
              body: z.string(),
              conflicts: z.array(z.string()),
              /** Failed checks; correct the text before publishing. */
              problems: z.array(z.string()),
              questions: z.array(z.string()),
              citations: z.array(
                z.object({
                  title: z.string(),
                  kind: z.enum(["answer", "file", "received", "unknown"]),
                  url: z.string().optional(),
                  quote: z.string(),
                }),
              ),
            }),
          ),
          unanswered: z.array(z.object({ title: z.string(), missing: z.string() })),
        })
        .nullable(),
      published: z
        .object({
          documentId: z.string().min(1),
          sections: z.array(
            z.object({
              sectionId: z.string(),
              heading: z.string(),
              body: z.string(),
              edited: z.boolean(),
            }),
          ),
          publishedAt: z.string().optional(),
          publishedBy: z.string().optional(),
          outdated: z.boolean(),
          hasPrevious: z.boolean(),
          version: z.number().int().positive(),
          /** When a person last published it or confirmed that it is right. */
          confirmedAt: z.string().optional(),
          /** Null until the files were compared for the first time. */
          sourceCheck: z
            .object({
              at: z.string(),
              changed: z.array(z.string()),
              unavailable: z.boolean(),
              failed: z.boolean(),
            })
            .nullable(),
        })
        .nullable(),
    }),
  ),
});

export type LabelDocumentsResponse = z.infer<typeof LabelDocumentsResponseSchema>;

export const ClassifyImportedResponseSchema = z.object({
  queued: z.number().int().nonnegative(),
});

export type ClassifyImportedResponse = z.infer<typeof ClassifyImportedResponseSchema>;

export const KnowledgeGenerationViewSchema = z.object({
  generationId: z.string().min(1),
  tenantId: z.string().min(1),
  homeId: z.string().min(1),
  kind: z.literal("label_index"),
  version: z.number().int().positive(),
  state: z.enum(["draft", "active", "retired"]),
});

export const ListKnowledgeGenerationsResponseSchema = z.object({
  tenantId: z.string().min(1),
  homeId: z.string().min(1),
  generations: z.array(KnowledgeGenerationViewSchema),
});

export const CreateKnowledgeGenerationSuccessorRequestSchema = z.object({
  tenantId: z.string().min(1).optional(),
  homeId: z.string().min(1).default("_company"),
});

export const CreateKnowledgeGenerationSuccessorResponseSchema = z.object({
  status: z.enum(["created", "already_draft"]),
  generation: KnowledgeGenerationViewSchema,
});

export const ReindexKnowledgeGenerationRequestSchema = z.object({
  sourceGenerationId: z.string().min(1).optional(),
});

export const ReindexKnowledgeGenerationResponseSchema = z.object({
  status: z.literal("reindexed"),
  sourceGenerationId: z.string().min(1),
  targetGenerationId: z.string().min(1),
  copied: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
});

export const AlignKnowledgeGenerationLabelsResponseSchema = z.object({
  status: z.literal("aligned"),
  generationId: z.string().min(1),
  updated: z.number().int().nonnegative(),
  unchanged: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  skippedDocuments: z.array(
    z.object({
      documentId: z.string().min(1),
      title: z.string(),
      labelKeys: z.array(z.string()),
    }),
  ),
});

export const ActivateKnowledgeGenerationRequestSchema = z.object({
  force: z.boolean().optional(),
});

export const ActivateKnowledgeGenerationResponseSchema = z.object({
  status: z.enum(["activated", "already_active"]),
  generation: KnowledgeGenerationViewSchema,
});

export const RollbackKnowledgeGenerationRequestSchema = z.object({
  tenantId: z.string().min(1).optional(),
  homeId: z.string().min(1).default("_company"),
  generationId: z.string().min(1).optional(),
});

export const RollbackKnowledgeGenerationResponseSchema = z.object({
  status: z.literal("rolled_back"),
  generation: KnowledgeGenerationViewSchema,
});