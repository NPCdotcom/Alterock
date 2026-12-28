import { randomUUID } from "node:crypto";
import {
  askAzureOpenAIForJson,
  type AzureOpenAIConfig,
} from "../ai/azure-openai-json.js";
import {
  LESSON_SITUATIONS,
  listLessons,
  type AddedLesson,
  type AnswerLesson,
  type LessonRepository,
  type LessonTest,
} from "./answer-lessons.js";
import {
  findProductData,
  type ProductData,
  type ProductDataFinding,
} from "./lesson-product-data.js";
import type { OperationPattern } from "./operation-summary.js";

export type LessonText = Omit<AnswerLesson, "lessonId">;

export const LESSON_LIMITS = { title: 60, text: 600 };

const MAX_CANDIDATES = 3;

const PROMPT = [
  "You improve how a support assistant writes replies. It serves many different products.",
  "You get counts of what reviewers found wrong, and the lessons the assistant already follows. You do not know the products.",
  "subject: product (about the product), tool (about a general tool), both. vague: the inquiry told too little to find a cause. saidMissing: the reply said that information was missing. hadEvidence: the reply cited material.",
  "problem: unsupported (a fact without or against the evidence), off_question (did not answer the question), amount (too much or too little), should_ask (should have asked back), wording (not fit for the reader), rewritten (a person changed most of it).",
  `Write at most ${MAX_CANDIDATES} new lessons against the most frequent problems. Write none when the lessons already say it.`,
  "Each lesson tells how to treat an inquiry, never what a product does. Name no product, company, person, address or example.",
  "situation: always, the subject it is for, or vague. title: one short line in Japanese for the reviewers. text: one or two plain English sentences for the assistant, with nothing that only one AI model understands.",
  'Return ONLY a JSON object: {"lessons":[{"situation":"...","title":"...","text":"..."}]}.',
].join("\n");

/** Writes lessons from counts alone, so there is nothing it could copy. */
export async function proposeLessons(
  config: AzureOpenAIConfig,
  input: { patterns: OperationPattern[]; lessons: AnswerLesson[] },
): Promise<LessonText[]> {
  const answer = await askAzureOpenAIForJson(config, {
    system: PROMPT,
    user: JSON.stringify({
      // Field by field: a field added to the type later does not slip out.
      counts: input.patterns.map(
        ({ subject, vague, saidMissing, hadEvidence, problem, inquiries }) => ({
          subject,
          vague,
          saidMissing,
          hadEvidence,
          problem,
          inquiries,
        }),
      ),
      lessons: input.lessons.map(({ situation, text }) => ({ situation, text })),
    }),
    maxTokens: 900,
  });
  if (!Array.isArray(answer.lessons)) {
    throw new Error("the answer has no lessons");
  }
  return answer.lessons
    .slice(0, MAX_CANDIDATES)
    .map(readLesson)
    .filter((lesson) => lesson !== null);
}

function readLesson(value: unknown): LessonText | null {
  const row = (value ?? {}) as Record<string, unknown>;
  const situation = LESSON_SITUATIONS.find((item) => item === row.situation);
  const { title, text } = row;
  if (!situation || typeof title !== "string" || typeof text !== "string") {
    return null;
  }
  const lesson = { situation, title: title.trim(), text: text.trim() };
  return lesson.title &&
    lesson.text &&
    lesson.title.length <= LESSON_LIMITS.title &&
    lesson.text.length <= LESSON_LIMITS.text
    ? lesson
    : null;
}

const sameText = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

export type AddLessonResult =
  | { kind: "added"; lessonId: string }
  | { kind: "known" }
  | { kind: "product_data"; findings: ProductDataFinding[] };

/** The only way in for a new lesson. It starts as a candidate. */
export async function addCandidate(input: {
  repository: LessonRepository;
  tenantId: string;
  lesson: LessonText & { lessonId?: string };
  source: AddedLesson["source"];
  actor: string;
  productData: ProductData;
  now?: string;
}): Promise<AddLessonResult> {
  const { situation, title, text } = input.lesson;
  const findings = findProductData({ title, text }, input.productData);
  if (findings.length > 0) return { kind: "product_data", findings };
  const lessonId = input.lesson.lessonId ?? randomUUID();
  const known = await listLessons(input.repository, input.tenantId);
  if (
    known.some(
      (item) =>
        item.lessonId === lessonId || sameText(item.text) === sameText(text),
    )
  ) {
    return { kind: "known" };
  }
  const added = await input.repository.addLesson({
    lessonId,
    situation,
    title,
    text,
    tenantId: input.tenantId,
    source: input.source,
    createdBy: input.actor,
    createdAt: input.now ?? new Date().toISOString(),
  });
  return added ? { kind: "added", lessonId } : { kind: "known" };
}

export const LESSON_FILE_FORMAT = "alterock-lessons@1";

/** What is handed on. No person, no date, no product. */
export type LessonFile = {
  format: typeof LESSON_FILE_FORMAT;
  lessons: Array<
    AnswerLesson & { test: Pick<LessonTest, "model" | "runs" | "questions" | "points"> }
  >;
};

export async function exportLessons(input: {
  repository: LessonRepository;
  tenantId: string;
  productData: ProductData;
}): Promise<
  | { kind: "exported"; file: LessonFile }
  /** A product added later may be named in an older lesson. */
  | { kind: "product_data"; title: string; findings: ProductDataFinding[] }
> {
  const lessons: LessonFile["lessons"] = [];
  for (const { status, added } of await listLessons(
    input.repository,
    input.tenantId,
  )) {
    if (status !== "adopted" || !added?.test) continue;
    const { lessonId, situation, title, text, test } = added;
    const findings = findProductData(added, input.productData);
    if (findings.length > 0) return { kind: "product_data", title, findings };
    const { model, runs, questions, points } = test;
    lessons.push({
      lessonId,
      situation,
      title,
      text,
      test: { model, runs, questions, points },
    });
  }
  return { kind: "exported", file: { format: LESSON_FILE_FORMAT, lessons } };
}
