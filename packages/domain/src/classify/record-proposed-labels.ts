import { emitAudit } from "../audit/emit-audit.js";
import type { AuditRepository } from "../audit/types.js";
import type { InquiryLabelAssignment, InquiryRecord } from "../intake/types.js";
import type { LabelSource } from "./assign-labels.js";

export const labelKeysOf = (labels: InquiryLabelAssignment[]): string[] =>
  labels.map((label) => label.labelKey);

/**
 * Keeps what was proposed, and what it replaced. The labels are already saved,
 * so a failure here must not make the caller assign them again.
 */
export async function recordProposedLabels(input: {
  auditRepository?: AuditRepository;
  inquiry: InquiryRecord;
  /** The labels before, when they were chosen again. */
  previous?: InquiryRecord;
  source?: LabelSource;
  correlationId: string;
  now: string;
}): Promise<void> {
  const { inquiry, previous } = input;
  try {
    await emitAudit({
      auditRepository: input.auditRepository,
      tenantId: inquiry.tenantId,
      inquiryId: inquiry.inquiryId,
      correlationId: input.correlationId,
      category: "state",
      action: "labels.proposed",
      actor: previous ? "system:reclassify" : "system:classify",
      objectType: "Inquiry",
      objectId: inquiry.inquiryId,
      productIds: inquiry.productIds,
      toState: "labels_proposed",
      detail: {
        proposed: labelKeysOf(inquiry.labels),
        ...(input.source ?? { promptVersion: "none", model: "none" }),
        ...(previous && {
          previous: labelKeysOf(previous.labels),
          previousStatus: previous.labelConfirmationStatus,
        }),
      },
      now: input.now,
    });
  } catch (error) {
    console.error("proposed labels were not recorded", {
      inquiryId: inquiry.inquiryId,
      error: error instanceof Error ? error.message : error,
    });
  }
}
