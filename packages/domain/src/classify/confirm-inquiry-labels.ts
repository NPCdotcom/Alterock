import { emitAudit } from "../audit/emit-audit.js";
import type { AuditRepository } from "../audit/types.js";
import { labelKeysOf } from "./record-proposed-labels.js";
import type {
  InquiryLabelAssignment,
  InquiryRecord,
  IntakeWorkerRepository,
} from "../intake/types.js";

export type ConfirmInquiryLabelsResult =
  | { kind: "confirmed"; inquiry: InquiryRecord; revised: boolean }
  | { kind: "already_confirmed"; inquiry: InquiryRecord }
  | { kind: "not_proposed"; inquiry: InquiryRecord }
  | { kind: "not_found"; inquiryId: string }
  | { kind: "rejected"; reason: string };

export async function confirmInquiryLabels(input: {
  inquiryId: string;
  actor: string;
  labels?: InquiryLabelAssignment[];
  repository: IntakeWorkerRepository;
  auditRepository?: AuditRepository;
  correlationId?: string;
  now?: string;
}): Promise<ConfirmInquiryLabelsResult> {
  if (!input.inquiryId || typeof input.inquiryId !== "string") {
    return { kind: "rejected", reason: "inquiryId is required" };
  }
  if (!input.actor || typeof input.actor !== "string" || !input.actor.trim()) {
    return { kind: "rejected", reason: "actor is required" };
  }
  if (input.labels !== undefined) {
    if (!Array.isArray(input.labels)) {
      return { kind: "rejected", reason: "labels must be an array" };
    }
    for (const label of input.labels) {
      if (!label?.labelId || !label?.labelKey) {
        return { kind: "rejected", reason: "each label requires labelId and labelKey" };
      }
    }
  }

  const now = input.now ?? new Date().toISOString();
  const result = await input.repository.confirmInquiryLabels({
    inquiryId: input.inquiryId,
    actor: input.actor.trim(),
    labels: input.labels,
    correlationId: input.correlationId ?? `confirm:${input.inquiryId}`,
    now,
  });

  if (result.outcome === "not_found") {
    return { kind: "not_found", inquiryId: input.inquiryId };
  }
  if (result.outcome === "already_confirmed") {
    return { kind: "already_confirmed", inquiry: result.inquiry };
  }
  if (result.outcome === "not_proposed") {
    return { kind: "not_proposed", inquiry: result.inquiry };
  }

  const proposed = labelKeysOf(result.proposed);
  const confirmed = labelKeysOf(result.inquiry.labels);
  // The screen always sends labels, so sending them is not a change in itself.
  const revised =
    proposed.length !== confirmed.length ||
    proposed.some((key) => !confirmed.includes(key));
  const correlationId = input.correlationId ?? `confirm:${input.inquiryId}`;
  await emitAudit({
    auditRepository: input.auditRepository,
    tenantId: result.inquiry.tenantId,
    inquiryId: result.inquiry.inquiryId,
    correlationId,
    category: "decision",
    action: "labels.confirmed",
    actor: input.actor.trim(),
    objectType: "Inquiry",
    objectId: result.inquiry.inquiryId,
    productIds: result.inquiry.productIds,
    fromState: "labels_proposed",
    toState: "labels_confirmed",
    detail: { revised, proposed, confirmed },
    now,
  });

  return {
    kind: "confirmed",
    inquiry: result.inquiry,
    revised,
  };
}
