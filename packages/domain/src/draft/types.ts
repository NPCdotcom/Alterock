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
  /** Composer provenance (Charter §B.8). */
  composerMode?: "mock" | "azure_openai";
  promptVersion?: string;
  modelDeployment?: string;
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
  body: string;
  createdAt: string;
};

export type InquiryReviewSummary = {
  draft?: AnswerDraftRecord;
  commentCount: number;
};

export type AnswerDraftRepository = {
  getDraft(draftId: string): Promise<AnswerDraftRecord | null>;
  getLatestDraftForInquiry(inquiryId: string): Promise<AnswerDraftRecord | null>;
  createDraft(draft: AnswerDraftRecord): Promise<AnswerDraftRecord>;
  /** Null when missing, or when expectedUpdatedAt no longer matches. */
  saveDraft(
    draft: AnswerDraftRecord,
    options?: { expectedUpdatedAt?: string },
  ): Promise<AnswerDraftRecord | null>;
  /** Idempotent by commentId; returns the stored comment. */
  addReviewComment(comment: ReviewCommentRecord): Promise<ReviewCommentRecord>;
  listReviewComments(inquiryId: string): Promise<ReviewCommentRecord[]>;
  listReviewSummaries(
    inquiryIds: string[],
  ): Promise<Map<string, InquiryReviewSummary>>;
};
