import type { InquiryRecord } from "../intake/types.js";
import {
  REVIEW_REASONS,
  type AnswerDraftHistoryRecord,
  type AnswerDraftRecord,
  type ReviewCommentRecord,
  type ReviewReason,
} from "./types.js";
import type { InquirySubject } from "./understand-inquiry.js";

/** lacking_material is about the documents of a product, so no lesson helps. */
const PROBLEMS = [
  ...REVIEW_REASONS.filter((reason) => reason !== "lacking_material"),
  "rewritten",
] as const;

export type OperationProblem =
  | Exclude<ReviewReason, "lacking_material">
  /** A person changed most of the reply. */
  | "rewritten";

/**
 * All that ever leaves a product: fixed codes and a count. No text, no name,
 * no id, and not how many or which products it came from.
 */
export type OperationPattern = {
  subject: InquirySubject;
  /** The inquiry told too little to find a cause. */
  vague: boolean;
  /** The reply said that something was missing. */
  saidMissing: boolean;
  hadEvidence: boolean;
  problem: OperationProblem;
  inquiries: number;
};

export type LessonOutcome = {
  lessonId: string;
  approved: number;
  rejected: number;
};

export type OperationSummary = {
  patterns: OperationPattern[];
  lessons: LessonOutcome[];
};

/** Seen in fewer, it may only be the way of one product. */
const MIN_PRODUCTS = 2;
const MIN_INQUIRIES = 3;
const REWRITTEN_BELOW = 0.5;

export function summarizeOperation(input: {
  inquiries: InquiryRecord[];
  history: AnswerDraftHistoryRecord[];
  comments: ReviewCommentRecord[];
  /** Products in use. Those given up are no longer counted. */
  products: Array<{ tenantId: string; productId: string }>;
}): OperationSummary {
  const productKey = (tenantId: string, productId: string) =>
    JSON.stringify([tenantId, productId]);
  const active = new Set(
    input.products.map((item) => productKey(item.tenantId, item.productId)),
  );
  const historyOf = groupBy(input.history, (item) => item.draft.inquiryId);
  const commentsOf = groupBy(input.comments, (item) => item.inquiryId);
  const found = new Map<string, { products: Set<string>; inquiries: number }>();
  const outcomes = new Map<string, { approved: number; rejected: number }>();

  for (const inquiry of input.inquiries) {
    const product = inquiry.productIds
      .map((productId) => productKey(inquiry.tenantId, productId))
      .find((key) => active.has(key));
    if (!product) continue;
    const { problems, decided } = readInquiry(
      historyOf.get(inquiry.inquiryId) ?? [],
      commentsOf.get(inquiry.inquiryId) ?? [],
    );
    for (const key of problems) {
      const entry = found.get(key) ?? { products: new Set(), inquiries: 0 };
      entry.products.add(product);
      entry.inquiries += 1;
      found.set(key, entry);
    }
    for (const lessonId of decided?.lessonIds ?? []) {
      const entry = outcomes.get(lessonId) ?? { approved: 0, rejected: 0 };
      entry[decided!.approved ? "approved" : "rejected"] += 1;
      outcomes.set(lessonId, entry);
    }
  }
  return {
    patterns: [...found]
      .filter(
        ([, { products, inquiries }]) =>
          products.size >= MIN_PRODUCTS && inquiries >= MIN_INQUIRIES,
      )
      .map(([key, { inquiries }]) => ({ ...patternOf(key), inquiries }))
      .sort((a, b) => b.inquiries - a.inquiries),
    lessons: [...outcomes].map(([lessonId, counts]) => ({ lessonId, ...counts })),
  };
}

function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

type Pattern = Omit<OperationPattern, "inquiries">;

const patternOf = (key: string) => JSON.parse(key) as Pattern;

function readInquiry(
  history: AnswerDraftHistoryRecord[],
  comments: ReviewCommentRecord[],
): {
  problems: Set<string>;
  decided?: { approved: boolean; lessonIds: string[] };
} {
  const problems = new Set<string>();
  const written = history.filter(
    ({ kind, draft }) => kind === "generated" && subjectOf(draft),
  );
  const add = (draft: AnswerDraftRecord, problem: string | undefined) => {
    const known = PROBLEMS.find((item) => item === problem);
    if (!known) return;
    const pattern: Pattern = {
      subject: subjectOf(draft)!,
      vague: /\+read:\w+\+vague\b/.test(draft.promptVersion ?? ""),
      saidMissing: draft.segments.some(({ kind }) => kind === "missing"),
      hadEvidence: draft.segments.some(
        ({ citationDocumentIds }) => citationDocumentIds.length > 0,
      ),
      problem: known,
    };
    problems.add(JSON.stringify(pattern));
  };
  /** What the AI had written at that time. */
  const writtenBefore = (at: string) =>
    written.filter((item) => item.recordedAt <= at).at(-1)?.draft;

  for (const comment of comments) {
    const draft = writtenBefore(comment.createdAt);
    if (draft) add(draft, comment.reason);
  }
  // Undoing a decision takes it back, so only a last decision counts.
  const last = history.filter(({ kind }) => kind !== "replaced").at(-1);
  const original = last?.kind === "decided" && writtenBefore(last.recordedAt);
  if (!last || !original) return { problems };
  add(original, last.draft.decisionReason);
  if (similarity(textOf(original), textOf(last.draft)) < REWRITTEN_BELOW) {
    add(original, "rewritten");
  }
  return {
    problems,
    decided: {
      approved: last.draft.status === "approved",
      lessonIds: original.lessonIds ?? [],
    },
  };
}

/** Undefined when the AI failed and a stand-in text was used. */
function subjectOf(draft: AnswerDraftRecord): InquirySubject | undefined {
  if (
    draft.composerMode !== "azure_openai" ||
    draft.promptVersion?.includes("+fallback")
  ) {
    return undefined;
  }
  return draft.promptVersion?.match(/\+read:(product|tool|both)\b/)?.[1] as
    | InquirySubject
    | undefined;
}

const textOf = (draft: AnswerDraftRecord) =>
  draft.segments.map(({ text }) => text.replace(/\s/g, "")).join("");

/** Share of letter pairs that both texts have. */
function similarity(a: string, b: string): number {
  const pairs = (text: string) => {
    const counts = new Map<string, number>();
    for (let i = 0; i + 1 < text.length; i += 1) {
      const pair = text.slice(i, i + 2);
      counts.set(pair, (counts.get(pair) ?? 0) + 1);
    }
    return counts;
  };
  const total = Math.max(0, a.length - 1) + Math.max(0, b.length - 1);
  if (total === 0) return 1;
  const other = pairs(b);
  let shared = 0;
  for (const [pair, count] of pairs(a)) {
    shared += Math.min(count, other.get(pair) ?? 0);
  }
  return (2 * shared) / total;
}
