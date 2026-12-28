import type { AuditRecord } from "../audit/types.js";
import type { AnswerDraftHistoryRecord } from "../draft/types.js";
import { suggestedOf } from "./record-label-suggestions.js";
import type { LabelSuggestionRecord } from "./types.js";

/** Decided before measuring; see label-vector-production.md. */
const MIN_CONFIRMED = 30;
const MIN_ADDED = 10;
const MIN_FOUND = 0.5;
const MAX_NEEDLESS = 0.5;

/** Counts only: no text, no label and no id. */
export type LabelSuggestionSummary = {
  /** Noted inquiries whose labels a person has confirmed since. */
  confirmed: number;
  /** Labels people added, and how many of them had been noted. */
  added: number;
  addedSuggested: number;
  /** Replies that said something was missing: where suggestions would show. */
  lackingReplies: number;
  /** Suggestions there that nobody had added. */
  needless: number;
  /** waiting: too few to judge. */
  verdict: "waiting" | "passed" | "failed";
};

const sameLabels = (a: string[], b: string[]) =>
  a.length === b.length && a.every((key) => b.includes(key));

const stringsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(String) : [];

export function summarizeLabelSuggestions(input: {
  suggestions: LabelSuggestionRecord[];
  /** Of the inquiries with a suggestion. */
  audits: AuditRecord[];
  history: AnswerDraftHistoryRecord[];
}): LabelSuggestionSummary {
  const counts = {
    confirmed: 0,
    added: 0,
    addedSuggested: 0,
    lackingReplies: 0,
    needless: 0,
  };
  for (const inquiryId of new Set(input.suggestions.map((item) => item.inquiryId))) {
    const decision = input.audits
      .filter((item) => item.inquiryId === inquiryId && item.action === "labels.confirmed")
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
      .at(-1);
    if (!decision) continue;
    const proposed = stringsOf(decision.detail?.proposed);
    const note = input.suggestions
      .filter(
        (item) =>
          item.inquiryId === inquiryId &&
          item.createdAt <= decision.createdAt &&
          sameLabels(item.proposed, proposed),
      )
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
      .at(-1);
    if (!note) continue;
    const suggested = suggestedOf(note.candidates);
    const added = stringsOf(decision.detail?.confirmed).filter(
      (key) => !proposed.includes(key),
    );
    counts.confirmed += 1;
    counts.added += added.length;
    counts.addedSuggested += added.filter((key) => suggested.includes(key)).length;
    if (saidMissing(input.history, inquiryId, decision.createdAt)) {
      counts.lackingReplies += 1;
      counts.needless += suggested.filter((key) => !added.includes(key)).length;
    }
  }
  return { ...counts, verdict: verdictOf(counts) };
}

/** What the AI wrote last with the confirmed labels. A stand-in text says nothing. */
function saidMissing(
  history: AnswerDraftHistoryRecord[],
  inquiryId: string,
  since: string,
): boolean {
  const written = history
    .filter(
      ({ kind, draft, recordedAt }) =>
        kind === "generated" &&
        draft.inquiryId === inquiryId &&
        recordedAt >= since &&
        !draft.promptVersion?.includes("+fallback"),
    )
    .sort((a, b) => (a.recordedAt < b.recordedAt ? -1 : 1))
    .at(-1);
  return written?.draft.segments.some(({ kind }) => kind === "missing") ?? false;
}

function verdictOf(
  counts: Omit<LabelSuggestionSummary, "verdict">,
): LabelSuggestionSummary["verdict"] {
  if (
    counts.confirmed < MIN_CONFIRMED ||
    counts.added < MIN_ADDED ||
    counts.lackingReplies === 0
  ) {
    return "waiting";
  }
  return counts.addedSuggested / counts.added >= MIN_FOUND &&
    counts.needless / counts.lackingReplies <= MAX_NEEDLESS
    ? "passed"
    : "failed";
}
