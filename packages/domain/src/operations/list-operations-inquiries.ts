import type { IntakeWorkerRepository } from "../intake/types.js";
import type {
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
}): Promise<ListOperationsInquiriesResult> {
  if (!input.tenantId?.trim()) {
    return { kind: "rejected", reason: "tenantId is required" };
  }

  const inquiries = await input.repository.listInquiries({
    tenantId: input.tenantId.trim(),
    productId: input.productId?.trim() || undefined,
  });
  const jobs = await input.repository.listJobsByInquiryIds(
    inquiries.map((inquiry) => inquiry.inquiryId),
  );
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
    const link = await input.repository.getExternalLinkByInquiry(inquiry.inquiryId);
    const attention = deriveAttention({
      classificationStatus: inquiry.classificationStatus,
      jobs: inquiryJobs,
      linkState: link?.state,
    });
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
