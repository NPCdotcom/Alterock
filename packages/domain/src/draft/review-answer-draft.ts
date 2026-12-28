import { emitAudit } from "../audit/emit-audit.js";
import type { AuditRepository } from "../audit/types.js";
import type { IntakeWorkerRepository } from "../intake/types.js";
import type { KnowledgeGenerationRepository } from "../knowledge/types.js";
import type { AnswerReflectionRepository } from "../reflection/types.js";
import { knowledgeDocumentNaturalKey } from "../retrieval/index-knowledge-document.js";
import type { KnowledgeDocumentRepository } from "../retrieval/types.js";
import { draftHistoryRecord } from "./draft-history.js";
import type {
  AnswerDraftRecord,
  AnswerDraftRepository,
  ReviewReason,
} from "./types.js";

export type ReviewAnswerDraftResult =
  | { kind: "submitted" | "approved" | "rejected"; draft: AnswerDraftRecord }
  | { kind: "already_submitted" | "already_approved" | "already_rejected"; draft: AnswerDraftRecord }
  | { kind: "not_found"; draftId: string }
  /** Someone else changed the draft after it was read. */
  | { kind: "stale"; draftId: string }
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
  const saved = await input.draftRepository.saveDraft(
    {
      ...current,
      status: "in_review",
      updatedBy: input.actor.trim(),
      updatedAt: now,
      decidedBy: undefined,
      decisionNote: undefined,
      decisionReason: undefined,
    },
    { expectedUpdatedAt: current.updatedAt },
  );
  if (!saved) {
    return { kind: "stale", draftId: input.draftId };
  }
  return { kind: "submitted", draft: saved };
}

export async function decideAnswerDraftReview(input: {
  draftId: string;
  actor: string;
  decision: "approve" | "reject";
  note?: string;
  /** Used only when declining. */
  reason?: ReviewReason;
  /** updatedAt of the version the reviewer was looking at. */
  expectedUpdatedAt?: string;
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

  if (input.expectedUpdatedAt && input.expectedUpdatedAt !== current.updatedAt) {
    return { kind: "stale", draftId: input.draftId };
  }

  const now = input.now ?? new Date().toISOString();
  const nextStatus = input.decision === "approve" ? "approved" : "rejected";
  const decided: AnswerDraftRecord = {
    ...current,
    status: nextStatus,
    updatedBy: input.actor.trim(),
    decidedBy: input.actor.trim(),
    decisionNote: input.note?.trim() || undefined,
    decisionReason: input.decision === "reject" ? input.reason : undefined,
    updatedAt: now,
  };
  const saved = await input.draftRepository.saveDraft(decided, {
    expectedUpdatedAt: current.updatedAt,
    history: [draftHistoryRecord("decided", decided, input.actor.trim(), now)],
  });
  if (!saved) {
    return { kind: "stale", draftId: input.draftId };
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

export type ReopenAnswerDraftResult =
  | { kind: "reopened" | "already_open"; draft: AnswerDraftRecord }
  | { kind: "not_found"; draftId: string }
  | { kind: "stale"; draftId: string }
  /** Only the person who decided may take the decision back. */
  | { kind: "not_decider"; decidedBy?: string }
  /** A reply to the customer was started, so the approval must stand. */
  | { kind: "already_reflected"; draftId: string }
  | { kind: "rejected_input"; reason: string };

/** Take back a decision: the draft returns to review and leaves the knowledge base. */
export async function reopenAnswerDraftReview(input: {
  draftId: string;
  actor: string;
  draftRepository: AnswerDraftRepository;
  inquiryRepository: IntakeWorkerRepository;
  reflectionRepository: AnswerReflectionRepository;
  documentRepository: KnowledgeDocumentRepository;
  generationRepository: KnowledgeGenerationRepository;
  auditRepository?: AuditRepository;
  now?: string;
}): Promise<ReopenAnswerDraftResult> {
  const actor = input.actor?.trim();
  if (!actor) {
    return { kind: "rejected_input", reason: "actor is required" };
  }
  const { draftId } = input;
  const current = await input.draftRepository.getDraft(draftId);
  if (!current) {
    return { kind: "not_found", draftId };
  }
  if (current.status === "in_review") {
    return { kind: "already_open", draft: current };
  }
  if (current.status === "draft") {
    return { kind: "rejected_input", reason: "draft has no decision to undo" };
  }
  if (current.decidedBy !== actor) {
    return { kind: "not_decider", decidedBy: current.decidedBy };
  }
  if (await input.reflectionRepository.getLatestForDraft(draftId)) {
    return { kind: "already_reflected", draftId };
  }

  const inquiry = await input.inquiryRepository.getInquiry(current.inquiryId);
  if (current.status === "approved" && inquiry) {
    // Remove from knowledge first: an unapproved answer must never be searchable.
    const home = {
      tenantId: inquiry.tenantId,
      homeId: inquiry.productIds[0] ?? "_company",
    };
    for (const generation of await input.generationRepository.listGenerations(home)) {
      await input.documentRepository.deleteByNaturalKey(
        knowledgeDocumentNaturalKey({
          ...home,
          generationId: generation.generationId,
          sourceType: "backlog",
          externalId: inquiry.inquiryId,
        }),
      );
    }
  }

  const now = input.now ?? new Date().toISOString();
  const saved = await input.draftRepository.saveDraft(
    {
      ...current,
      status: "in_review",
      updatedBy: actor,
      updatedAt: now,
      decidedBy: undefined,
      decisionNote: undefined,
      decisionReason: undefined,
    },
    {
      expectedUpdatedAt: current.updatedAt,
      history: [draftHistoryRecord("reopened", current, actor, now)],
    },
  );
  if (!saved) {
    return { kind: "stale", draftId };
  }
  // A reply may have started between the check above and the save. The reply path
  // re-reads the draft after recording itself, so at least one side backs off.
  if (await input.reflectionRepository.getLatestForDraft(draftId)) {
    await input.draftRepository.saveDraft(current, {
      expectedUpdatedAt: saved.updatedAt,
      history: [
        draftHistoryRecord("decided", current, current.decidedBy, now),
      ],
    });
    return { kind: "already_reflected", draftId };
  }

  await emitAudit({
    auditRepository: input.auditRepository,
    tenantId: current.tenantId,
    inquiryId: current.inquiryId,
    correlationId: `draft-review:${draftId}`,
    category: "decision",
    action: "draft.reopened",
    actor,
    objectType: "AnswerDraft",
    objectId: draftId,
    productIds: inquiry?.productIds,
    fromState: current.status,
    toState: "in_review",
    now,
  });
  return { kind: "reopened", draft: saved };
}
