import type { AnswerDraftRecord, AnswerDraftRepository, AnswerDraftSegment } from "./types.js";

export type EditAnswerDraftResult =
  | { kind: "edited"; draft: AnswerDraftRecord }
  | { kind: "not_found"; draftId: string }
  /** Someone else changed the draft after it was read. */
  | { kind: "stale"; draftId: string }
  | { kind: "rejected"; reason: string };

export async function editAnswerDraft(input: {
  draftId: string;
  actor: string;
  title?: string;
  segments?: AnswerDraftSegment[];
  /** updatedAt of the version the editor was looking at. */
  expectedUpdatedAt?: string;
  draftRepository: AnswerDraftRepository;
  now?: string;
}): Promise<EditAnswerDraftResult> {
  if (!input.actor?.trim()) {
    return { kind: "rejected", reason: "actor is required" };
  }
  const current = await input.draftRepository.getDraft(input.draftId);
  if (!current) {
    return { kind: "not_found", draftId: input.draftId };
  }
  // Reviewers may correct the text while it is in review; only approval freezes it.
  if (current.status === "approved") {
    return {
      kind: "rejected",
      reason: `draft is not editable in status=${current.status}`,
    };
  }
  if (input.expectedUpdatedAt && input.expectedUpdatedAt !== current.updatedAt) {
    return { kind: "stale", draftId: input.draftId };
  }
  if (input.segments !== undefined) {
    if (!Array.isArray(input.segments) || input.segments.length === 0) {
      return { kind: "rejected", reason: "segments must be a non-empty array" };
    }
    for (const segment of input.segments) {
      if (!segment.segmentId || !segment.kind || !segment.text?.trim()) {
        return {
          kind: "rejected",
          reason: "each segment requires segmentId, kind, and text",
        };
      }
      if (!["fact", "inference", "missing"].includes(segment.kind)) {
        return { kind: "rejected", reason: `invalid segment kind: ${segment.kind}` };
      }
    }
  }

  const now = input.now ?? new Date().toISOString();
  const next: AnswerDraftRecord = {
    ...current,
    title: input.title?.trim() || current.title,
    segments: input.segments
      ? input.segments.map((segment) => ({
          ...segment,
          text: segment.text.trim(),
          citationDocumentIds: [...segment.citationDocumentIds],
        }))
      : current.segments.map((segment) => ({
          ...segment,
          citationDocumentIds: [...segment.citationDocumentIds],
        })),
    status: current.status === "in_review" ? "in_review" : "draft",
    updatedBy: input.actor.trim(),
    updatedAt: now,
    decidedBy: undefined,
    decisionNote: undefined,
    decisionReason: undefined,
  };

  const saved = await input.draftRepository.saveDraft(next, {
    expectedUpdatedAt: current.updatedAt,
  });
  if (!saved) {
    return { kind: "stale", draftId: input.draftId };
  }
  return { kind: "edited", draft: saved };
}
