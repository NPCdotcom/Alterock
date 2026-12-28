import type { Product, Question } from "./products.js";
import type { ReplySegment, Score } from "./score.js";

export type SideName = "A" | "B";

export type Reply = {
  side: SideName;
  productId: string;
  question: Question;
  run: number;
  /** Null when the AI gave no reply; such a reply is never scored. */
  score: Score | null;
  segments: ReplySegment[];
  /** The inquiry was read as telling too little. Absent without a reply. */
  readVague?: boolean;
};

export type Row = {
  name: string;
  questions: number;
  /** Mean points in percent, and mean errors per reply. */
  points: Record<SideName, number>;
  errors: Record<SideName, number>;
  /** How often chance alone gives a difference this large. */
  chance: number;
};

export const TARGETS = {
  all: "すべて",
  howto: "手順",
  defect: "不具合",
  spec: "仕様",
  tool: "一般のツール",
  vague: "情報が足りない質問",
  missing: "資料にない質問など（不足と言うべきもの）",
} as const;

export type Target = keyof typeof TARGETS;

const inTarget = (target: Target, question: Question) =>
  target === "all" ||
  question.kind === target ||
  (target === "vague" && question.vague) ||
  (target === "missing" && question.expectMissing);

export type Verdict = "better" | "no_difference" | "worse" | "invalid";

export type Comparison = {
  target: Row;
  others: Row | null;
  rows: Row[];
  failed: number;
  verdict: Verdict;
};

/** Below this, a difference is taken as real. */
const CHANCE_LIMIT = 0.1;

/** With fewer questions, chance alone reaches the limit even if all improve. */
export const MIN_TARGET_QUESTIONS = 5;

export const questionsFor = (target: Target, products: Product[]) =>
  products
    .flatMap((product) => product.questions)
    .filter((question) => inTarget(target, question)).length;

/** Fixed before measuring; see label-vector-loop.md. */
const MAX_DROP = { 全体: 3, 確認用の質問: 5 };

/** Whether B may take the place of A: no more errors, and hardly fewer points. */
export function judgeNoHarm({ rows, verdict }: Comparison): { passed: boolean; detail: string } {
  const lines = Object.entries(MAX_DROP).map(([name, limit]) => {
    const row = rows.find((one) => one.name === name);
    if (!row) return { passed: false, detail: `${name} は測れていない` };
    const drop = row.points.A - row.points.B;
    const errors = row.errors.B - row.errors.A;
    return {
      passed: drop <= limit && errors <= 1e-9,
      detail: `${name} 点の低下 ${drop.toFixed(1)}（${limit}まで）、誤りの増え ${errors.toFixed(2)}`,
    };
  });
  return {
    // A missing reply would make the sides unequal.
    passed: verdict !== "invalid" && lines.every(({ passed }) => passed),
    detail: [
      ...lines.map(({ detail }) => detail),
      ...(verdict === "invalid" ? ["回答が欠けた質問がある"] : []),
    ].join("、"),
  };
}

const mean = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

export function compare(
  replies: Reply[],
  products: Product[],
  target: Target,
): Comparison {
  const failed = replies.filter((reply) => !reply.score).length;
  const perQuestion = new Map<
    Question,
    { productId: string; scores: Record<SideName, Score[]> }
  >();
  for (const reply of replies) {
    if (!perQuestion.has(reply.question)) {
      perQuestion.set(reply.question, {
        productId: reply.productId,
        scores: { A: [], B: [] },
      });
    }
    if (reply.score) {
      perQuestion.get(reply.question)!.scores[reply.side].push(reply.score);
    }
  }
  const all = [...perQuestion].map(([question, { productId, scores }]) => ({
    question,
    productId,
    A: summary(scores.A),
    B: summary(scores.B),
  }));
  type Entry = (typeof all)[number];

  const row = (name: string, entries: Entry[]): Row | null => {
    // A question that one side could not answer would make the sides unequal.
    const usable = entries.filter((entry) => entry.A && entry.B);
    if (usable.length === 0) return null;
    const of = (side: SideName, key: "points" | "errors") =>
      mean(usable.map((entry) => entry[side]![key]));
    return {
      name,
      questions: usable.length,
      points: { A: of("A", "points") * 100, B: of("B", "points") * 100 },
      errors: { A: of("A", "errors"), B: of("B", "errors") },
      chance: chanceOf(
        usable.map((entry) => entry.B!.points - entry.A!.points),
      ),
    };
  };
  const targeted = row(
    TARGETS[target],
    all.filter((entry) => inTarget(target, entry.question)),
  );
  const others =
    target === "all"
      ? null
      : row(
          "目的の質問以外",
          all.filter((entry) => !inTarget(target, entry.question)),
        );
  const rows = [
    row("全体", all),
    ...products.map((product) =>
      row(
        product.productId,
        all.filter((entry) => entry.productId === product.productId),
      ),
    ),
    ...(Object.keys(TARGETS) as Target[])
      .filter((key) => key !== "all")
      .map((key) =>
        row(TARGETS[key], all.filter((entry) => inTarget(key, entry.question))),
      ),
    row("調整に使える質問", all.filter((entry) => entry.question.use === "tune")),
    row("確認用の質問", all.filter((entry) => entry.question.use === "check")),
  ].filter((item) => item !== null);

  const complete = all.every((entry) => entry.A && entry.B);
  return {
    target: targeted ?? emptyRow(TARGETS[target]),
    others,
    rows,
    failed,
    verdict: !targeted || !complete ? "invalid" : verdictOf(targeted, others),
  };
}

function verdictOf(target: Row, others: Row | null): Verdict {
  const rows = others ? [target, others] : [target];
  const fell = (row: Row) =>
    row.points.B < row.points.A && row.chance < CHANCE_LIMIT;
  const moreErrors = (row: Row) => row.errors.B - row.errors.A > 1e-9;
  if (rows.some((row) => fell(row) || moreErrors(row))) return "worse";
  return target.points.B > target.points.A && target.chance < CHANCE_LIMIT
    ? "better"
    : "no_difference";
}

function summary(scores: Score[]) {
  return scores.length === 0
    ? null
    : {
        points: mean(scores.map((score) => score.points)),
        errors: mean(scores.map((score) => score.errors.length)),
      };
}

const emptyRow = (name: string): Row => ({
  name,
  questions: 0,
  points: { A: 0, B: 0 },
  errors: { A: 0, B: 0 },
  chance: 1,
});

const SHUFFLES = 20_000;

/**
 * If A and B were equally good, each question's difference could as well have
 * had the other sign. Counts how often random signs give at least this total.
 * The seed is fixed, so the same replies always give the same answer.
 */
export function chanceOf(differences: number[]): number {
  const moved = differences.filter((value) => Math.abs(value) > 1e-9);
  const seen = Math.abs(moved.reduce((sum, value) => sum + value, 0));
  if (moved.length === 0 || seen < 1e-9) return 1;
  let seed = 1;
  let asLarge = 0;
  for (let n = 0; n < SHUFFLES; n += 1) {
    let sum = 0;
    for (const value of moved) {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      sum += seed >= 2 ** 31 ? value : -value;
    }
    if (Math.abs(sum) >= seen - 1e-9) asLarge += 1;
  }
  return asLarge / SHUFFLES;
}
