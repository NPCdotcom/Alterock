import { randomUUID } from "node:crypto";
import type {
  AnswerDraftRepository,
  ReviewCommentRecord,
  ReviewReason,
  ReviewVerdict,
} from "./types.js";

export type AddReviewCommentResult =
  | { kind: "added"; comment: ReviewCommentRecord }
  | { kind: "not_found"; draftId: string }
  | { kind: "rejected"; reason: string };

export async function addReviewComment(input: {
  draftId: string;
  actor: string;
  body?: string;
  verdict?: ReviewVerdict;
  reason?: ReviewReason;
  commentId?: string;
  draftRepository: AnswerDraftRepository;
  now?: string;
}): Promise<AddReviewCommentResult> {
  const actor = input.actor?.trim();
  const body = input.body?.trim() ?? "";
  if (!actor) {
    return { kind: "rejected", reason: "actor is required" };
  }
  if (!body && !input.verdict) {
    return { kind: "rejected", reason: "body or verdict is required" };
  }
  const draft = await input.draftRepository.getDraft(input.draftId);
  if (!draft) {
    return { kind: "not_found", draftId: input.draftId };
  }
  const comment = await input.draftRepository.addReviewComment({
    commentId: input.commentId ?? randomUUID(),
    inquiryId: draft.inquiryId,
    draftId: draft.draftId,
    tenantId: draft.tenantId,
    actor,
    verdict: input.verdict,
    reason: input.verdict === "needs_fix" ? input.reason : undefined,
    body,
    createdAt: input.now ?? new Date().toISOString(),
  });
  return { kind: "added", comment };
}
