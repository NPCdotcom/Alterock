import { emitAudit } from "../audit/emit-audit.js";
import type { AuditRepository } from "../audit/types.js";
import { labelKeysOf } from "./record-proposed-labels.js";
import type {
  InquiryLabelAssignment,
  InquiryRecord,
  IntakeWorkerRepository,
} from "../intake/types.js";
import { taxonomyHomeKey, type TaxonomyRepository } from "../taxonomy/types.js";

export type ConfirmInquiryLabelsResult =
  | { kind: "confirmed"; inquiry: InquiryRecord; revised: boolean }
  | { kind: "already_confirmed"; inquiry: InquiryRecord }
  | { kind: "not_proposed"; inquiry: InquiryRecord }
  | { kind: "not_found"; inquiryId: string }
  /** Added labels that the product does not have, or no longer uses. */
  | { kind: "unknown_labels"; labelKeys: string[] }
  | { kind: "rejected"; reason: string };

/**
 * The labels to keep. One that a person added is taken from the label list of
 * the product, never from the request.
 */
async function chosenLabels(input: {
  labels: InquiryLabelAssignment[];
  inquiry: InquiryRecord;
  taxonomy: Pick<TaxonomyRepository, "getActiveCatalog">;
}): Promise<InquiryLabelAssignment[] | { unknown: string[] }> {
  const proposed = new Map(
    input.inquiry.labels.map((label) => [label.labelKey, label]),
  );
  const keys = [...new Set(input.labels.map(({ labelKey }) => labelKey))];
  if (keys.every((key) => proposed.has(key))) {
    return keys.map((key) => proposed.get(key)!);
  }
  const catalog = await input.taxonomy.getActiveCatalog(
    taxonomyHomeKey(input.inquiry),
  );
  const active = new Map(
    catalog?.labels
      .filter(({ status }) => status === "active")
      .map((label) => [label.key, label]),
  );
  const unknown = keys.filter((key) => !proposed.has(key) && !active.has(key));
  if (unknown.length > 0) return { unknown };
  return keys.map(
    (key) =>
      proposed.get(key) ?? {
        labelId: active.get(key)!.labelId,
        labelKey: key,
        confidence: 1,
      },
  );
}

export async function confirmInquiryLabels(input: {
  inquiryId: string;
  actor: string;
  labels?: InquiryLabelAssignment[];
  repository: IntakeWorkerRepository;
  auditRepository?: AuditRepository;
  /** When set, labels are checked against those of the product. */
  taxonomy?: Pick<TaxonomyRepository, "getActiveCatalog">;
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

  let { labels } = input;
  if (labels && input.taxonomy) {
    const inquiry = await input.repository.getInquiry(input.inquiryId);
    if (!inquiry) {
      return { kind: "not_found", inquiryId: input.inquiryId };
    }
    // Once confirmed, nothing is saved: a second click is answered as before.
    if (inquiry.labelConfirmationStatus === "proposed") {
      const chosen = await chosenLabels({ labels, inquiry, taxonomy: input.taxonomy });
      if ("unknown" in chosen) {
        return { kind: "unknown_labels", labelKeys: chosen.unknown };
      }
      labels = chosen;
    }
  }

  const now = input.now ?? new Date().toISOString();
  const result = await input.repository.confirmInquiryLabels({
    inquiryId: input.inquiryId,
    actor: input.actor.trim(),
    labels,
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
