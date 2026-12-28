import { randomUUID } from "node:crypto";
import type {
  AnswerDraftHistoryKind,
  AnswerDraftHistoryRecord,
  AnswerDraftRecord,
} from "./types.js";

export function draftHistoryRecord(
  kind: AnswerDraftHistoryKind,
  draft: AnswerDraftRecord,
  actor: string,
  recordedAt: string,
): AnswerDraftHistoryRecord {
  return { recordId: randomUUID(), kind, actor, recordedAt, draft };
}
