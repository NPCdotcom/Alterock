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

export type AnswerDraftRepository = {
  getDraft(draftId: string): Promise<AnswerDraftRecord | null>;
  getLatestDraftForInquiry(inquiryId: string): Promise<AnswerDraftRecord | null>;
  createDraft(draft: AnswerDraftRecord): Promise<AnswerDraftRecord>;
  saveDraft(draft: AnswerDraftRecord): Promise<AnswerDraftRecord | null>;
};
