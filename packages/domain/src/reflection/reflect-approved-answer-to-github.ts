import { randomUUID } from "node:crypto";
import type { AnswerDraftRepository } from "../draft/types.js";
import type { IntakeWorkerRepository } from "../intake/types.js";
import { composeReflectionBody } from "./compose-reflection-body.js";
import type { ReflectApprovedAnswerResult } from "./reflect-approved-answer.js";
import type {
  AnswerReflectionRecord,
  AnswerReflectionRepository,
  GitHubAnswerReflector,
} from "./types.js";
import { githubReflectionNaturalKey } from "./types.js";

export type ReflectApprovedAnswerToGitHubResult =
  | ReflectApprovedAnswerResult
  | { kind: "not_linked"; inquiryId: string };

export class GitHubReflectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GitHubReflectionError";
  }
}

export async function reflectApprovedAnswerToGitHub(input: {
  draftId: string;
  actor: string;
  draftRepository: AnswerDraftRepository;
  inquiryRepository: IntakeWorkerRepository;
  reflectionRepository: AnswerReflectionRepository;
  github: GitHubAnswerReflector;
  now?: string;
}): Promise<ReflectApprovedAnswerToGitHubResult> {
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

  const link = await input.inquiryRepository.getExternalLinkByInquiry(
    inquiry.inquiryId,
  );
  if (
    !link ||
    link.state !== "linked" ||
    link.externalNumber === null ||
    !link.repository
  ) {
    return { kind: "not_linked", inquiryId: inquiry.inquiryId };
  }

  const naturalKey = githubReflectionNaturalKey({
    tenantId: inquiry.tenantId,
    repository: link.repository,
    issueNumber: link.externalNumber,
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
        target: "github",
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

  try {
    const reflected = await input.github.reflectAnswer({
      repository: link.repository,
      issueNumber: link.externalNumber,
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
    return {
      kind: "reflected",
      reflection,
      created: !existing,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "github reflection failed";
    const failed: AnswerReflectionRecord = {
      ...reflection,
      status: "failed",
      lastError: message,
      updatedAt: now,
      actor,
      body,
    };
    const saved = await input.reflectionRepository.saveReflection(failed);
    return { kind: "failed", reflection: saved ?? failed };
  }
}
