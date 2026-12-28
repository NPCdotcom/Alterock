import { randomUUID } from "node:crypto";
import type { AuditRepository } from "../audit/types.js";
import type { AnswerDraftRepository } from "../draft/types.js";
import type { InquiryRecord, IntakeWorkerRepository } from "../intake/types.js";
import type { LabelAssigner, LabelSource } from "./assign-labels.js";
import { recordProposedLabels } from "./record-proposed-labels.js";

export type ReclassifyInquiryQueueMessage = {
  schemaVersion: "ReclassifyInquiryQueue.v1";
  inquiryId: string;
  correlationId?: string;
  actor?: string;
};

export type ReclassifyInquiryResult =
  | {
      kind: "reclassified";
      inquiry: InquiryRecord;
      previousState: InquiryRecord["state"];
    }
  | { kind: "not_found"; inquiryId: string }
  /** A draft is under review or approved; its labels must not change. */
  | { kind: "blocked"; inquiryId: string; draftStatus: string }
  /** Someone changed the inquiry while labels were being assigned. */
  | { kind: "conflict"; inquiryId: string }
  | { kind: "rejected"; reason: string };

export function resolveReclassifyMessage(
  raw: unknown,
): ReclassifyInquiryQueueMessage | { error: string } {
  if (!raw || typeof raw !== "object") {
    return { error: "message must be an object" };
  }
  const message = raw as Partial<ReclassifyInquiryQueueMessage>;
  if (message.schemaVersion !== "ReclassifyInquiryQueue.v1") {
    return { error: "unsupported schemaVersion" };
  }
  if (!message.inquiryId || typeof message.inquiryId !== "string") {
    return { error: "inquiryId is required" };
  }
  return {
    schemaVersion: "ReclassifyInquiryQueue.v1",
    inquiryId: message.inquiryId.trim(),
    correlationId:
      typeof message.correlationId === "string" && message.correlationId.trim()
        ? message.correlationId.trim()
        : undefined,
    actor:
      typeof message.actor === "string" && message.actor.trim()
        ? message.actor.trim()
        : undefined,
  };
}

async function findBlockingDraftStatus(
  inquiryId: string,
  drafts: AnswerDraftRepository,
): Promise<string | null> {
  const draft = await drafts.getLatestDraftForInquiry(inquiryId);
  return draft?.status === "in_review" || draft?.status === "approved"
    ? draft.status
    : null;
}

export async function reclassifyInquiry(input: {
  inquiryId: string;
  repository: IntakeWorkerRepository;
  draftRepository: AnswerDraftRepository;
  assigner: LabelAssigner;
  auditRepository?: AuditRepository;
  correlationId?: string;
  now?: string;
}): Promise<ReclassifyInquiryResult> {
  const inquiryId = input.inquiryId?.trim();
  if (!inquiryId) {
    return { kind: "rejected", reason: "inquiryId is required" };
  }
  const inquiry = await input.repository.getInquiry(inquiryId);
  if (!inquiry) {
    return { kind: "not_found", inquiryId };
  }

  const blockedBefore = await findBlockingDraftStatus(
    inquiryId,
    input.draftRepository,
  );
  if (blockedBefore) {
    return { kind: "blocked", inquiryId, draftStatus: blockedBefore };
  }

  let source: LabelSource | undefined;
  const labels = await input.assigner.assignLabels({
    inquiry,
    onSource: (chosenBy) => {
      source = chosenBy;
    },
  });
  // Assigning can take seconds; a draft may have been submitted meanwhile.
  const blockedAfter = await findBlockingDraftStatus(
    inquiryId,
    input.draftRepository,
  );
  if (blockedAfter) {
    return { kind: "blocked", inquiryId, draftStatus: blockedAfter };
  }
  const now = input.now ?? new Date().toISOString();
  const correlationId = input.correlationId ?? randomUUID();
  const applied = await input.repository.applyInquiryClassification({
    inquiryId: inquiry.inquiryId,
    labels,
    classificationStatus: "classified",
    correlationId,
    now,
    force: true,
    expectedUpdatedAt: inquiry.updatedAt,
  });

  if (applied.outcome === "not_found") {
    return { kind: "not_found", inquiryId };
  }
  if (applied.outcome === "conflict") {
    return { kind: "conflict", inquiryId };
  }
  if (applied.outcome === "already_classified") {
    return {
      kind: "rejected",
      reason: "unexpected already_classified during forced reclassify",
    };
  }
  await recordProposedLabels({
    auditRepository: input.auditRepository,
    inquiry: applied.inquiry,
    previous: inquiry,
    source,
    correlationId,
    now,
  });
  return {
    kind: "reclassified",
    inquiry: applied.inquiry,
    previousState: inquiry.state,
  };
}

export async function processReclassifyInquiry(input: {
  message: unknown;
  repository: IntakeWorkerRepository;
  draftRepository: AnswerDraftRepository;
  assigner: LabelAssigner;
  auditRepository?: AuditRepository;
  now?: string;
}): Promise<ReclassifyInquiryResult> {
  const resolved = resolveReclassifyMessage(input.message);
  if ("error" in resolved) {
    return { kind: "rejected", reason: resolved.error };
  }
  return reclassifyInquiry({
    inquiryId: resolved.inquiryId,
    repository: input.repository,
    draftRepository: input.draftRepository,
    assigner: input.assigner,
    auditRepository: input.auditRepository,
    correlationId: resolved.correlationId,
    now: input.now,
  });
}
