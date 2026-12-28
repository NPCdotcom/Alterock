import { readFileSync } from "node:fs";
import { z } from "zod";
import {
  searchDocumentsByLabels,
  similarityScore,
  tokenizeForSimilarity,
} from "@alterock/domain";
import { chanceOf } from "./compare.js";
import { ProductSchema, type OfficialPage, type Product } from "./products.js";
import { setUp, TENANT } from "./run.js";

/** What the live search returns at most, and what a second way may add. */
export const LABEL_LIMIT = 20;
export const MAX_ADDED = 3;
/** Decided before measuring: mean of unrelated documents added per question. */
export const MAX_UNRELATED = 2;

export const SEARCH_KINDS = {
  similar: "ラベルでは漏れるが、言葉は似ている",
  reworded: "ラベルでは漏れ、言葉も違う",
  plain: "普通の質問",
  none: "答えの資料がない",
} as const;

const SearchQuestionSchema = z
  .object({
    id: z.string().min(1),
    /** check: only totals are shown, so that nobody tunes to it. */
    use: z.enum(["tune", "check"]),
    kind: z.enum(["similar", "reworded", "plain", "none"]),
    /** As confirmed by a person, who may have chosen a wrong one. */
    labels: z.array(z.string().min(1)).min(1),
    title: z.string().min(1),
    body: z.string().min(1),
    /** Documents that answer it. Any one is enough. */
    right: z.array(z.string().min(1)),
  })
  .refine(
    ({ kind, right }) => (kind === "none") === (right.length === 0),
    "only a question of kind none has no right document",
  );

const SearchSetSchema = z.object({
  productId: z.string().min(1),
  /** Added to those of the product. */
  documents: ProductSchema.shape.documents,
  questions: z.array(SearchQuestionSchema).min(1),
});

export type SearchQuestion = z.infer<typeof SearchQuestionSchema>;
export type SearchSet = z.infer<typeof SearchSetSchema>;

export function loadSearchSets(
  products: Product[],
  directory = new URL("../search/", import.meta.url),
): SearchSet[] {
  return products.map(({ productId }) =>
    SearchSetSchema.parse(
      JSON.parse(readFileSync(new URL(`${productId}.json`, directory), "utf8")),
    ),
  );
}

export type SearchDocument = { id: string; title: string; body: string };

type Scores = Array<{ id: string; score: number }>;

/** Gives every document a score for a question. Another way of searching is one more of these. */
export type Ranker = (
  question: { title: string; body: string },
  documents: SearchDocument[],
) => Scores | Promise<Scores>;

export const byWords: Ranker = (question, documents) => {
  const asked = tokenizeForSimilarity(`${question.title}\n${question.body}`);
  return documents.map(({ id, title, body }) => ({
    id,
    score: similarityScore(asked, tokenizeForSimilarity(`${title}\n${body}`)),
  }));
};

export type Searched = {
  question: SearchQuestion;
  /** What the labels find now. */
  labels: string[];
  /** All labelled documents by score, best first. */
  ranked: Array<{ id: string; score: number }>;
};

/**
 * Pages without labels are left out: they reach the AI whatever the search finds.
 */
export async function searchAll(input: {
  products: Product[];
  sets: SearchSet[];
  officialPages: OfficialPage[];
  ranker: Ranker;
}): Promise<Searched[]> {
  const searched: Searched[] = [];
  for (const set of input.sets) {
    const product = input.products.find((one) => one.productId === set.productId)!;
    const documents = [...product.documents, ...set.documents];
    const store = await setUp(
      { ...product, documents, questions: [] },
      input.officialPages,
    );
    const labelled = documents.filter(({ labels }) => labels.length > 0);
    for (const question of set.questions) {
      const result = await searchDocumentsByLabels({
        tenantId: TENANT,
        homeId: set.productId,
        labelKeys: question.labels,
        limit: 100,
        repository: store.documents,
        generationRepository: store.generations,
        taxonomyRepository: store.taxonomy,
      });
      if ("kind" in result) throw new Error(`${question.id}: ${result.reason}`);
      searched.push({
        question,
        // Titles are ordered by the language of the computer; fixed here, so
        // that the same documents are cut everywhere.
        labels: result.hits
          .sort(
            (a, b) =>
              b.score - a.score ||
              a.document.title.localeCompare(b.document.title, "ja"),
          )
          .slice(0, LABEL_LIMIT)
          .map(({ document }) => document.source.externalId!),
        ranked: (await input.ranker(question, labelled)).sort(
          (a, b) => b.score - a.score || a.id.localeCompare(b.id, "en"),
        ),
      });
    }
  }
  return searched;
}

/** The best few that the labels did not find. */
export function addedBy({ labels, ranked }: Searched, cutoff: number): string[] {
  return ranked
    .filter(({ id, score }) => score >= cutoff && !labels.includes(id))
    .slice(0, MAX_ADDED)
    .map(({ id }) => id);
}

const isTarget = ({ question }: Searched) =>
  question.kind === "similar" || question.kind === "reworded";

const holds = ({ question }: Searched, ids: string[]) =>
  question.right.some((id) => ids.includes(id));

export type SearchRow = {
  name: string;
  questions: number;
  /** Null when the questions have no right document. */
  labels: number | null;
  alone: number | null;
  both: number | null;
  unrelated: number;
};

export function rowOf(
  name: string,
  searched: Searched[],
  cutoff: number,
): SearchRow {
  const answered = searched.filter(({ question }) => question.right.length > 0);
  const count = (idsOf: (one: Searched) => string[]) =>
    answered.length === 0
      ? null
      : answered.filter((one) => holds(one, idsOf(one))).length;
  return {
    name,
    questions: searched.length,
    labels: count(({ labels }) => labels),
    alone: count(({ ranked }) =>
      ranked
        .filter(({ score }) => score >= cutoff)
        .slice(0, MAX_ADDED)
        .map(({ id }) => id),
    ),
    both: count((one) => [...one.labels, ...addedBy(one, cutoff)]),
    unrelated:
      searched
        .map(
          (one) =>
            addedBy(one, cutoff).filter((id) => !one.question.right.includes(id))
              .length,
        )
        .reduce((sum, value) => sum + value, 0) / Math.max(1, searched.length),
  };
}

/**
 * The cutoff that finds the most of the missed documents without adding too many
 * unrelated ones; of equals, the strictest. Null when none keeps to the limit.
 */
export function chooseCutoff(searched: Searched[]): number | null {
  let best: { cutoff: number; found: number } | null = null;
  for (let step = 95; step >= 1; step -= 1) {
    const cutoff = step / 100;
    if (rowOf("", searched, cutoff).unrelated > MAX_UNRELATED) continue;
    const found = rowOf("", searched.filter(isTarget), cutoff).both ?? 0;
    if (!best || found > best.found) best = { cutoff, found };
  }
  return best?.cutoff ?? null;
}

export function searchRows(searched: Searched[], cutoff: number): SearchRow[] {
  const kinds = Object.keys(SEARCH_KINDS) as Array<keyof typeof SEARCH_KINDS>;
  return [
    rowOf("目的の質問", searched.filter(isTarget), cutoff),
    ...kinds.map((kind) =>
      rowOf(
        SEARCH_KINDS[kind],
        searched.filter(({ question }) => question.kind === kind),
        cutoff,
      ),
    ),
    rowOf("すべて", searched, cutoff),
  ];
}

/**
 * How often chance alone gives a difference this large between two ways of
 * adding documents, over the questions that the labels miss.
 */
export function chanceBetween(
  one: { searched: Searched[]; cutoff: number },
  other: { searched: Searched[]; cutoff: number },
): number {
  const found = ({ searched, cutoff }: typeof one) =>
    searched
      .filter(isTarget)
      .map((item) =>
        holds(item, [...item.labels, ...addedBy(item, cutoff)]) ? 1 : 0,
      );
  const before = found(one);
  return chanceOf(found(other).map((value, index) => value - before[index]!));
}
