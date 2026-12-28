import type { AnswerDraftRecord } from "../draft/types.js";

/**
 * The approved draft as the reply the asker reads: the same paragraphs, in the
 * same order, that the approver saw.
 */
export function composeReflectionBody(draft: AnswerDraftRecord): string {
  return draft.segments
    .map((segment) => segment.text.trim())
    .filter(Boolean)
    .join("\n\n");
}
