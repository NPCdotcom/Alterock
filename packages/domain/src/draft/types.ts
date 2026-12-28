/**
 * Why an answer had to change. Only codes, never text: a later stage counts
 * them across products. lacking_material is about the product's documents.
 */
export const REVIEW_REASONS = [
  "unsupported",
  "off_question",
  "amount",
  "should_ask",
  "wording",
  "lacking_material",
] as const;

export type ReviewReason = (typeof REVIEW_REASONS)[number];

export type AnswerDraftSegmentKind = "fact" | "inference" | "missing";

export type AnswerDraftStatus =
  | "draft"
  | "in_review"
  | "approved"
  | "rejected";

export type AnswerDraftSegment = {
  segmentId: string;
  kind: AnswerDraftSegmentKind;
  text: string;
  citationDocumentIds: string[];
};

export type AnswerDraftRecord = {
  draftId: string;
  inquiryId: string;
  tenantId: string;
  status: AnswerDraftStatus;
  title: string;
  segments: AnswerDraftSegment[];
  searchCriteriaLabelKeys: string[];
  createdBy: string;
  updatedBy: string;
  decidedBy?: string;
  decisionNote?: string;
  /** Only on a declined answer. */
  decisionReason?: ReviewReason;
  /** Composer provenance (Charter §B.8). */
  composerMode?: "mock" | "azure_openai";
  promptVersion?: string;
  modelDeployment?: string;
  /** The lessons the AI wrote it with. */
  lessonIds?: string[];
  createdAt: string;
  updatedAt: string;
};

export type ReviewVerdict = "good" | "needs_fix";

/** A teammate's opinion on an answer. It never changes the draft status. */
export type ReviewCommentRecord = {
  /** Client-supplied so that a resend does not post twice. */
  commentId: string;
  inquiryId: string;
  draftId: string;
  tenantId: string;
  actor: string;
  verdict?: ReviewVerdict;
  /** Only with verdict needs_fix. */
  reason?: ReviewReason;
  body: string;
  createdAt: string;
};

/**
 * generated: what the AI wrote. replaced: what a new AI answer took the place of.
 * reopened: the decision before it no longer counts.
 */
export type AnswerDraftHistoryKind =
  | "generated"
  | "replaced"
  | "decided"
  | "reopened";

/** One moment of a draft, kept as it was. Never updated. */
export type AnswerDraftHistoryRecord = {
  recordId: string;
  kind: AnswerDraftHistoryKind;
  actor: string;
  recordedAt: string;
  draft: AnswerDraftRecord;
};

export type InquiryReviewSummary = {
  draft?: AnswerDraftRecord;
  commentCount: number;
};

export type AnswerDraftRepository = {
  getDraft(draftId: string): Promise<AnswerDraftRecord | null>;
  getLatestDraftForInquiry(inquiryId: string): Promise<AnswerDraftRecord | null>;
  /** The history is stored together with the draft, or neither is. */
  createDraft(
    draft: AnswerDraftRecord,
    history?: AnswerDraftHistoryRecord[],
  ): Promise<AnswerDraftRecord>;
  /** Null when missing, or when expectedUpdatedAt no longer matches. */
  saveDraft(
    draft: AnswerDraftRecord,
    options?: {
      expectedUpdatedAt?: string;
      history?: AnswerDraftHistoryRecord[];
    },
  ): Promise<AnswerDraftRecord | null>;
  /** Oldest first. */
  listDraftHistory(inquiryId: string): Promise<AnswerDraftHistoryRecord[]>;
  /** Idempotent by commentId; returns the stored comment. */
  addReviewComment(comment: ReviewCommentRecord): Promise<ReviewCommentRecord>;
  listReviewComments(inquiryId: string): Promise<ReviewCommentRecord[]>;
  /** Of every inquiry. For counting, and to find product data in a lesson. */
  listAllHistory(): Promise<AnswerDraftHistoryRecord[]>;
  listAllReviewComments(): Promise<ReviewCommentRecord[]>;
  listReviewSummaries(
    inquiryIds: string[],
  ): Promise<Map<string, InquiryReviewSummary>>;
};
