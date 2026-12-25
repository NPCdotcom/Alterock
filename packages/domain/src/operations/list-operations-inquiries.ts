import type { IntakeWorkerRepository } from "../intake/types.js";
import type { AnswerDraftRecord, AnswerDraftRepository } from "../draft/types.js";
import type {
  OperationsAnswerSummary,
  OperationsFocus,
  OperationsInquiryRow,
  OperationsJobView,
} from "./types.js";

export type ListOperationsInquiriesResult =
  | { kind: "listed"; rows: OperationsInquiryRow[] }
  | { kind: "rejected"; reason: string };

function toJobView(
  job: Awaited<ReturnType<IntakeWorkerRepository["listJobsByInquiryIds"]>>[number],
): OperationsJobView {
  return {
    jobId: job.jobId,
    type: job.type,
    state: job.state,
    attempts: job.attempts,
    lastErrorCategory: job.lastErrorCategory,
    nextAttemptAt: job.nextAttemptAt,
  };
}

const ANSWER_EXCERPT_MAX = 160;

function toAnswerSummary(draft: AnswerDraftRecord): OperationsAnswerSummary {
  const text = draft.segments
    .filter((segment) => segment.kind !== "missing")
    .map((segment) => segment.text.trim())
    .join(" ");
  return {
    draftId: draft.draftId,
    status: draft.status,
    excerpt:
      text.length > ANSWER_EXCERPT_MAX
        ? `${text.slice(0, ANSWER_EXCERPT_MAX - 1)}…`
        : text,
    citationCount: new Set(
      draft.segments.flatMap((segment) => segment.citationDocumentIds),
    ).size,
    decidedBy: draft.decidedBy,
    updatedAt: draft.updatedAt,
  };
}

function deriveAttention(input: {
  classificationStatus: string;
  jobs: OperationsJobView[];
  linkState?: string | null;
}): OperationsInquiryRow["attention"] {
  if (
    input.classificationStatus === "failed" ||
    input.jobs.some((job) => job.state === "poison") ||
    input.linkState === "failed"
  ) {
    return "failed";
  }
  if (
    input.jobs.some((job) => job.state === "retry_wait" || job.state === "claimed") ||
    input.linkState === "reconciliation_required" ||
    input.linkState === "creating"
  ) {
    return "stuck";
  }
  return "none";
}

export async function listOperationsInquiries(input: {
  tenantId: string;
  productId?: string;
  focus?: OperationsFocus;
  repository: IntakeWorkerRepository;
  draftRepository?: AnswerDraftRepository;
}): Promise<ListOperationsInquiriesResult> {
  if (!input.tenantId?.trim()) {
    return { kind: "rejected", reason: "tenantId is required" };
  }

  const inquiries = await input.repository.listInquiries({
    tenantId: input.tenantId.trim(),
    productId: input.productId?.trim() || undefined,
  });
  const inquiryIds = inquiries.map((inquiry) => inquiry.inquiryId);
  const [jobs, links, reviews] = await Promise.all([
    input.repository.listJobsByInquiryIds(inquiryIds),
    input.repository.listExternalLinksByInquiryIds(inquiryIds),
    input.draftRepository?.listReviewSummaries(inquiryIds),
  ]);
  const jobsByInquiry = new Map<string, typeof jobs>();
  for (const job of jobs) {
    if (!job.inquiryId) {
      continue;
    }
    const list = jobsByInquiry.get(job.inquiryId) ?? [];
    list.push(job);
    jobsByInquiry.set(job.inquiryId, list);
  }

  const rows: OperationsInquiryRow[] = [];
  for (const inquiry of inquiries) {
    const inquiryJobs = (jobsByInquiry.get(inquiry.inquiryId) ?? []).map(toJobView);
    const attention = deriveAttention({
      classificationStatus: inquiry.classificationStatus,
      jobs: inquiryJobs,
      linkState: links.get(inquiry.inquiryId)?.state,
    });
    const review = reviews?.get(inquiry.inquiryId);
    rows.push({
      inquiryId: inquiry.inquiryId,
      tenantId: inquiry.tenantId,
      issueKey: inquiry.issueKey,
      title: inquiry.title,
      state: inquiry.state,
      classificationStatus: inquiry.classificationStatus,
      labelConfirmationStatus: inquiry.labelConfirmationStatus,
      productIds: [...inquiry.productIds],
      attention,
      answer: review?.draft ? toAnswerSummary(review.draft) : undefined,
      commentCount: review?.commentCount ?? 0,
      jobs: inquiryJobs,
      createdAt: inquiry.createdAt,
      updatedAt: inquiry.updatedAt,
    });
  }

  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const focus = input.focus ?? "all";
  if (focus === "attention") {
    return {
      kind: "listed",
      rows: rows.filter((row) => row.attention !== "none"),
    };
  }
  return { kind: "listed", rows };
}
