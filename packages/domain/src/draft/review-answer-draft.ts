import { emitAudit } from "../audit/emit-audit.js";
import type { AuditRepository } from "../audit/types.js";
import type { IntakeWorkerRepository } from "../intake/types.js";
import type { AnswerDraftRecord, AnswerDraftRepository } from "./types.js";

export type ReviewAnswerDraftResult =
  | { kind: "submitted" | "approved" | "rejected"; draft: AnswerDraftRecord }
  | { kind: "already_submitted" | "already_approved" | "already_rejected"; draft: AnswerDraftRecord }
  | { kind: "not_found"; draftId: string }
  | { kind: "rejected_input"; reason: string };

export async function submitAnswerDraft(input: {
  draftId: string;
  actor: string;
  draftRepository: AnswerDraftRepository;
  now?: string;
}): Promise<ReviewAnswerDraftResult> {
  if (!input.actor?.trim()) {
    return { kind: "rejected_input", reason: "actor is required" };
  }
  const current = await input.draftRepository.getDraft(input.draftId);
  if (!current) {
    return { kind: "not_found", draftId: input.draftId };
  }
  if (current.status === "in_review") {
    return { kind: "already_submitted", draft: current };
  }
  if (current.status === "approved") {
    return { kind: "rejected_input", reason: "approved draft cannot be submitted" };
  }
  if (current.status !== "draft" && current.status !== "rejected") {
    return {
      kind: "rejected_input",
      reason: `cannot submit from status=${current.status}`,
    };
  }

  const now = input.now ?? new Date().toISOString();
  const saved = await input.draftRepository.saveDraft({
    ...current,
    status: "in_review",
    updatedBy: input.actor.trim(),
    updatedAt: now,
  });
  if (!saved) {
    return { kind: "not_found", draftId: input.draftId };
  }
  return { kind: "submitted", draft: saved };
}

export async function decideAnswerDraftReview(input: {
  draftId: string;
  actor: string;
  decision: "approve" | "reject";
  note?: string;
  draftRepository: AnswerDraftRepository;
  inquiryRepository?: IntakeWorkerRepository;
  auditRepository?: AuditRepository;
  now?: string;
}): Promise<ReviewAnswerDraftResult> {
  if (!input.actor?.trim()) {
    return { kind: "rejected_input", reason: "actor is required" };
  }
  const current = await input.draftRepository.getDraft(input.draftId);
  if (!current) {
    return { kind: "not_found", draftId: input.draftId };
  }

  if (input.decision === "approve" && current.status === "approved") {
    return { kind: "already_approved", draft: current };
  }
  if (input.decision === "reject" && current.status === "rejected") {
    return { kind: "already_rejected", draft: current };
  }
  if (current.status !== "in_review") {
    return {
      kind: "rejected_input",
      reason: `draft must be in_review to decide (status=${current.status})`,
    };
  }

  const now = input.now ?? new Date().toISOString();
  const nextStatus = input.decision === "approve" ? "approved" : "rejected";
  const saved = await input.draftRepository.saveDraft({
    ...current,
    status: nextStatus,
    updatedBy: input.actor.trim(),
    decidedBy: input.actor.trim(),
    decisionNote: input.note?.trim() || undefined,
    updatedAt: now,
  });
  if (!saved) {
    return { kind: "not_found", draftId: input.draftId };
  }

  const inquiry = input.inquiryRepository
    ? await input.inquiryRepository.getInquiry(saved.inquiryId)
    : null;
  await emitAudit({
    auditRepository: input.auditRepository,
    tenantId: inquiry?.tenantId ?? "unknown",
    inquiryId: saved.inquiryId,
    correlationId: `draft-review:${saved.draftId}`,
    category: "decision",
    action: input.decision === "approve" ? "draft.approved" : "draft.rejected",
    actor: input.actor.trim(),
    objectType: "AnswerDraft",
    objectId: saved.draftId,
    productIds: inquiry?.productIds,
    fromState: "in_review",
    toState: nextStatus,
    detail: input.note?.trim() ? { note: input.note.trim() } : undefined,
    now,
  });

  return {
    kind: input.decision === "approve" ? "approved" : "rejected",
    draft: saved,
  };
}
