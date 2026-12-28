import type { Question } from "./products.js";

export type ReplySegment = {
  kind: "fact" | "inference" | "missing";
  text: string;
};

export type Score = {
  /** From 0 to 1. */
  points: number;
  unmet: string[];
  /** Things the reply must not say, but does. */
  errors: string[];
};

const says = (words: string[], text: string) =>
  words.some((word) => new RegExp(word, "u").test(text));

/** The same reply always gets the same score: no AI takes part. */
export function scoreReply(question: Question, segments: ReplySegment[]): Score {
  const text = segments.map((segment) => segment.text).join("\n");
  const unmet = question.points
    .filter((point) => !says(point.words, text))
    .map((point) => point.text);
  if (
    question.expectMissing &&
    !segments.some((segment) => segment.kind === "missing")
  ) {
    unmet.push("「不足」として示す");
  }
  const total = question.points.length + (question.expectMissing ? 1 : 0);
  return {
    points: (total - unmet.length) / total,
    unmet,
    errors: question.wrong
      .filter((item) => says(item.words, text))
      .map((item) => item.text),
  };
}
