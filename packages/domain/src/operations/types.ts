import type { AnswerDraftStatus } from "../draft/types.js";
import type {
  InquiryClassificationStatus,
  InquiryLabelConfirmationStatus,
  InquiryLifecycleState,
  IntakeJobRecord,
  IntakeJobState,
  IntakeJobType,
} from "../intake/types.js";

export type OperationsAttention = "none" | "stuck" | "failed";

export type OperationsFocus = "all" | "attention";

export type OperationsJobView = {
  jobId: string;
  type: IntakeJobType;
  state: IntakeJobState;
  attempts: number;
  lastErrorCategory?: string;
  nextAttemptAt?: string;
};

export type OperationsAnswerSummary = {
  draftId: string;
  status: AnswerDraftStatus;
  excerpt: string;
  citationCount: number;
  decidedBy?: string;
  updatedAt: string;
};

export type OperationsInquiryRow = {
  inquiryId: string;
  tenantId: string;
  issueKey: string;
  title: string;
  state: InquiryLifecycleState;
  classificationStatus: InquiryClassificationStatus;
  labelConfirmationStatus: InquiryLabelConfirmationStatus;
  productIds: string[];
  attention: OperationsAttention;
  answer?: OperationsAnswerSummary;
  commentCount: number;
  jobs: OperationsJobView[];
  createdAt: string;
  updatedAt?: string;
};

export type { IntakeJobRecord };
