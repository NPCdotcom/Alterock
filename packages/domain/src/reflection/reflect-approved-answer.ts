import { randomUUID } from "node:crypto";
import { emitAudit } from "../audit/emit-audit.js";
import type { AuditRepository } from "../audit/types.js";
import type { AnswerDraftRepository } from "../draft/types.js";
import { IMPORT_SPACE_KEY } from "../intake/import-inquiries.js";
import type { IntakeWorkerRepository } from "../intake/types.js";
import { composeReflectionBody } from "./compose-reflection-body.js";
import type {
  AnswerReflectionRecord,
  AnswerReflectionRepository,
  BacklogAnswerReflector,
} from "./types.js";
import { reflectionNaturalKey } from "./types.js";

export type ReflectApprovedAnswerResult =
  | {
      kind: "reflected";
      reflection: AnswerReflectionRecord;
      created: boolean;
    }
  | {
      kind: "already_reflected";
      reflection: AnswerReflectionRecord;
    }
  | { kind: "not_found"; draftId: string }
  | { kind: "not_approved"; draftId: string; status: string }
  | { kind: "inquiry_not_found"; inquiryId: string }
  | { kind: "failed"; reflection: AnswerReflectionRecord }
  | { kind: "rejected"; reason: string };

export class BacklogReflectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BacklogReflectionError";
  }
}

export async function reflectApprovedAnswer(input: {
  draftId: string;
  actor: string;
  draftRepository: AnswerDraftRepository;
  inquiryRepository: IntakeWorkerRepository;
  reflectionRepository: AnswerReflectionRepository;
  backlog: BacklogAnswerReflector;
  auditRepository?: AuditRepository;
  now?: string;
}): Promise<ReflectApprovedAnswerResult> {
  if (!input.actor?.trim()) {
    return { kind: "rejected", reason: "actor is required" };
  }
  if (!input.draftId) {
    return { kind: "rejected", reason: "draftId is required" };
  }

  const draft = await input.draftRepository.getDraft(input.draftId);
  if (!draft) {
    return { kind: "not_found", draftId: input.draftId };
  }
  if (draft.status !== "approved") {
    return {
      kind: "not_approved",
      draftId: draft.draftId,
      status: draft.status,
    };
  }

  const inquiry = await input.inquiryRepository.getInquiry(draft.inquiryId);
  if (!inquiry) {
    return { kind: "inquiry_not_found", inquiryId: draft.inquiryId };
  }

  if (inquiry.spaceKey === IMPORT_SPACE_KEY) {
    return { kind: "rejected", reason: "imported inquiry has no Backlog issue" };
  }

  const naturalKey = reflectionNaturalKey({
    tenantId: inquiry.tenantId,
    spaceKey: inquiry.spaceKey,
    projectKey: inquiry.projectKey,
    issueKey: inquiry.issueKey,
    draftId: draft.draftId,
  });

  const existing =
    await input.reflectionRepository.getByNaturalKey(naturalKey);
  if (existing?.status === "succeeded") {
    return { kind: "already_reflected", reflection: existing };
  }

  const now = input.now ?? new Date().toISOString();
  const body = composeReflectionBody({ draft, inquiry });
  const actor = input.actor.trim();
  const base: AnswerReflectionRecord = existing
    ? {
        ...existing,
        body,
        actor,
        updatedAt: now,
        attemptCount: existing.attemptCount + 1,
        lastError: undefined,
        externalCommentId: undefined,
        status: "failed",
      }
    : {
        reflectionId: randomUUID(),
        naturalKey,
        draftId: draft.draftId,
        inquiryId: inquiry.inquiryId,
        tenantId: inquiry.tenantId,
        target: "backlog",
        status: "failed",
        body,
        actor,
        attemptCount: 1,
        createdAt: now,
        updatedAt: now,
      };

  let reflection = existing
    ? ((await input.reflectionRepository.saveReflection(base)) ?? base)
    : await input.reflectionRepository.createReflection(base);

  // The approval may have been taken back since the first read.
  const latest = await input.draftRepository.getDraft(draft.draftId);
  if (latest?.status !== "approved" || latest.updatedAt !== draft.updatedAt) {
    return {
      kind: "not_approved",
      draftId: draft.draftId,
      status: latest?.status ?? "missing",
    };
  }

  try {
    const reflected = await input.backlog.reflectAnswer({
      tenantId: inquiry.tenantId,
      spaceKey: inquiry.spaceKey,
      projectKey: inquiry.projectKey,
      issueKey: inquiry.issueKey,
      body,
      idempotencyKey: naturalKey,
    });
    const succeeded: AnswerReflectionRecord = {
      ...reflection,
      status: "succeeded",
      externalCommentId: reflected.externalCommentId,
      lastError: undefined,
      updatedAt: now,
      actor,
      body,
    };
    const saved = await input.reflectionRepository.saveReflection(succeeded);
    reflection = saved ?? succeeded;
    await emitAudit({
      auditRepository: input.auditRepository,
      tenantId: inquiry.tenantId,
      inquiryId: inquiry.inquiryId,
      correlationId: `reflect:${draft.draftId}`,
      category: "side_effect",
      action: "reflection.succeeded",
      actor,
      objectType: "AnswerReflection",
      objectId: reflection.reflectionId,
      productIds: inquiry.productIds,
      toState: "succeeded",
      detail: { target: "backlog", externalCommentId: reflected.externalCommentId },
      now,
    });
    return {
      kind: "reflected",
      reflection,
      created: !existing,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "backlog reflection failed";
    const failed: AnswerReflectionRecord = {
      ...reflection,
      status: "failed",
      lastError: message,
      updatedAt: now,
      actor,
      body,
    };
    const saved = await input.reflectionRepository.saveReflection(failed);
    const failedReflection = saved ?? failed;
    await emitAudit({
      auditRepository: input.auditRepository,
      tenantId: inquiry.tenantId,
      inquiryId: inquiry.inquiryId,
      correlationId: `reflect:${draft.draftId}`,
      category: "failure",
      action: "reflection.failed",
      actor,
      objectType: "AnswerReflection",
      objectId: failedReflection.reflectionId,
      productIds: inquiry.productIds,
      toState: "failed",
      detail: { target: "backlog", error: message },
      now,
    });
    return { kind: "failed", reflection: failedReflection };
  }
}
