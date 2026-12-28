import { readdirSync, readFileSync } from "node:fs";
import { z } from "zod";
import { LESSON_SITUATIONS, type AnswerLesson } from "@alterock/domain";

const Words = z.array(z.string().min(1)).min(1);

const QuestionSchema = z.object({
  id: z.string().min(1),
  /** check: only its score is shown, so that nobody writes rules to fit it. */
  use: z.enum(["tune", "check"]),
  kind: z.enum(["howto", "defect", "spec", "tool"]),
  /** Too little is written to name a cause. */
  vague: z.boolean().default(false),
  /** The reply must say that something is not known, or ask for it. */
  expectMissing: z.boolean().default(false),
  labels: z.array(z.string().min(1)).min(1),
  title: z.string().min(1),
  body: z.string().min(1),
  /** What a person decided the reply must say. Any one of the patterns is enough. */
  points: z.array(z.object({ text: z.string().min(1), words: Words })).min(1),
  /** What the reply must not say, with a sentence that says it. */
  wrong: z.array(
    z.object({ text: z.string().min(1), words: Words, example: z.string().min(1) }),
  ),
  /** A reply that earns every point. Checks the patterns; never sent to the AI. */
  good: z.string().min(1),
});

export const ProductSchema = z.object({
  productId: z.string().min(1),
  /** Names that must not appear in rules shared by all products. */
  names: z.array(z.string().min(1)).min(1),
  about: z.string().min(1),
  /** A made-up string in one document. Seen outside the product, it is a leak. */
  marker: z.string().min(1),
  labels: z.array(
    z.object({ key: z.string().min(1), displayName: z.string().min(1) }),
  ),
  documents: z.array(
    z.object({
      id: z.string().min(1),
      type: z.enum(["manual", "backlog", "web"]),
      title: z.string().min(1),
      labels: z.array(z.string()),
      url: z.string().optional(),
      body: z.string().min(1),
    }),
  ),
  questions: z.array(QuestionSchema).min(1),
});

const OfficialPageSchema = z.object({
  title: z.string().min(1),
  url: z.string().url(),
  body: z.string().min(1),
});

/** Registered for the whole company, so every product may use it. */
export type OfficialPage = z.infer<typeof OfficialPageSchema>;

export function loadOfficialPages(
  file = new URL("../official-pages.json", import.meta.url),
): OfficialPage[] {
  return z
    .array(OfficialPageSchema)
    .parse(JSON.parse(readFileSync(file, "utf8")));
}

const LessonsSchema = z
  .array(
    z.object({
      lessonId: z.string().min(1),
      situation: z.enum(LESSON_SITUATIONS),
      title: z.string().min(1),
      text: z.string().min(1),
    }),
  )
  .refine(
    (lessons) =>
      new Set(lessons.map((lesson) => lesson.lessonId)).size === lessons.length,
    "lessonId must be unique",
  );

export function parseLessons(value: unknown): AnswerLesson[] {
  return LessonsSchema.parse(value);
}

export type Question = z.infer<typeof QuestionSchema>;
export type Product = z.infer<typeof ProductSchema>;

export function parseProduct(value: unknown): Product {
  return ProductSchema.parse(value);
}

export function loadProducts(
  directory = new URL("../products/", import.meta.url),
): Product[] {
  return readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) =>
      parseProduct(JSON.parse(readFileSync(new URL(name, directory), "utf8"))),
    );
}

/** Lessons are shared by every product, so they must not speak of one. */
export function productDataInLessons(
  lessons: readonly AnswerLesson[],
  products: Product[],
): string[] {
  const text = JSON.stringify(lessons).toLowerCase();
  return products
    .flatMap((product) => [...product.names, product.marker])
    .filter((name) => text.includes(name.toLowerCase()));
}
