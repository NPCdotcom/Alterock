import type { Product } from "./products.js";
import {
  LABEL_LIMIT,
  type Ranker,
  type SearchQuestion,
  type SearchSet,
} from "./search.js";

/**
 * Labels decide which documents are used; closeness only puts them in order and
 * points at labels that may be missing. See label-vector-loop.md.
 */

/** Decided before measuring: what a person is shown, and how much of it in vain. */
export const MAX_SUGGESTED = 2;
export const MAX_NEEDLESS = 1;

type LabelledDocument = Product["documents"][number];

export type Asked = {
  question: SearchQuestion;
  documents: LabelledDocument[];
  /** By document id. */
  closeness: Map<string, number>;
};

/** Every labelled document of the product, with how close it is to each question. */
export async function askAll(input: {
  products: Product[];
  sets: SearchSet[];
  ranker: Ranker;
  /** Label names tell what a short text is about. */
  withLabelNames?: boolean;
}): Promise<Asked[]> {
  const asked: Asked[] = [];
  for (const set of input.sets) {
    const product = input.products.find((one) => one.productId === set.productId)!;
    const names = new Map(product.labels.map(({ key, displayName }) => [key, displayName]));
    const documents = [...product.documents, ...set.documents].filter(
      ({ labels }) => labels.length > 0,
    );
    const texts = documents.map(({ id, title, body, labels }) => ({
      id,
      title: input.withLabelNames
        ? `${labels.map((key) => names.get(key)).join("、")}: ${title}`
        : title,
      body,
    }));
    for (const question of set.questions) {
      const scores = await input.ranker(question, texts);
      asked.push({
        question,
        documents,
        closeness: new Map(scores.map(({ id, score }) => [id, score])),
      });
    }
  }
  return asked;
}

/** What the labels find, cut as the live search does. By title is the order of today. */
export function findByLabels(
  { documents, closeness }: Asked,
  labels: string[],
  order: "title" | "closeness",
): string[] {
  return documents
    .map((document) => ({
      document,
      shared: document.labels.filter((key) => labels.includes(key)).length,
    }))
    .filter(({ shared }) => shared > 0)
    .sort(
      (a, b) =>
        b.shared - a.shared ||
        (order === "closeness"
          ? closeness.get(b.document.id)! - closeness.get(a.document.id)!
          : 0) ||
        a.document.title.localeCompare(b.document.title, "ja"),
    )
    .slice(0, LABEL_LIMIT)
    .map(({ document }) => document.id);
}

/** Labels of close documents that the question does not have, closest first. */
export function suggestLabels(asked: Asked, cutoff: number): string[] {
  const best = new Map<string, number>();
  for (const { id, labels } of asked.documents) {
    const score = asked.closeness.get(id)!;
    if (score < cutoff) continue;
    for (const key of labels) {
      if (asked.question.labels.includes(key)) continue;
      best.set(key, Math.max(best.get(key) ?? 0, score));
    }
  }
  return [...best]
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b, "en"))
    .slice(0, MAX_SUGGESTED)
    .map(([key]) => key);
}

const isRight = ({ question, documents }: Asked, key: string) =>
  documents.some(
    ({ id, labels }) => question.right.includes(id) && labels.includes(key),
  );

const isFound = ({ question }: Asked, ids: string[]) =>
  question.right.some((id) => ids.includes(id));

/** Already has a label of the right document, so no suggestion is needed. */
const hasRightLabel = (asked: Asked) =>
  asked.question.labels.some((key) => isRight(asked, key));

/** What the labels find once a person took only the suggestions that are right. */
export function findAfterSuggestion(asked: Asked, cutoff: number): string[] {
  const taken = suggestLabels(asked, cutoff).filter((key) => isRight(asked, key));
  return findByLabels(asked, [...asked.question.labels, ...taken], "closeness");
}

const needless = (asked: Asked, cutoff: number) =>
  suggestLabels(asked, cutoff).filter(
    (key) => hasRightLabel(asked) || !isRight(asked, key),
  ).length;

export type RoleRow = {
  name: string;
  questions: number;
  /** Null when the questions have no right document. */
  today: number | null;
  ordered: number | null;
  both: number | null;
  /** Suggestions a person has to turn down, per question. */
  needless: number;
};

function rowOf(name: string, asked: Asked[], cutoff: number): RoleRow {
  const answered = asked.filter(({ question }) => question.right.length > 0);
  const count = (idsOf: (one: Asked) => string[]) =>
    answered.length === 0
      ? null
      : answered.filter((one) => isFound(one, idsOf(one))).length;
  return {
    name,
    questions: asked.length,
    today: count((one) => findByLabels(one, one.question.labels, "title")),
    ordered: count((one) => findByLabels(one, one.question.labels, "closeness")),
    both: count((one) => findAfterSuggestion(one, cutoff)),
    needless:
      asked.reduce((sum, one) => sum + needless(one, cutoff), 0) /
      Math.max(1, asked.length),
  };
}

export const ROLE_KINDS = {
  cut: "上限で切れた質問",
  wrong: "ラベルが違う質問",
  plain: "普通の質問",
  none: "答えの資料がない質問",
} as const;

function kindOf(asked: Asked): keyof typeof ROLE_KINDS {
  const { kind } = asked.question;
  if (kind === "plain" || kind === "none") return kind;
  return hasRightLabel(asked) ? "cut" : "wrong";
}

export function roleRows(asked: Asked[], cutoff: number): RoleRow[] {
  return [
    ...(Object.keys(ROLE_KINDS) as Array<keyof typeof ROLE_KINDS>).map((kind) =>
      rowOf(
        ROLE_KINDS[kind],
        asked.filter((one) => kindOf(one) === kind),
        cutoff,
      ),
    ),
    rowOf("すべて", asked, cutoff),
  ];
}

/** The strictest cutoff that finds the most without asking too much in vain. */
export function chooseSuggestionCutoff(asked: Asked[]): number {
  let best = { cutoff: 1, found: -1 };
  for (let step = 100; step >= 1; step -= 1) {
    const cutoff = step / 100;
    const row = rowOf("", asked, cutoff);
    if (row.needless > MAX_NEEDLESS) continue;
    if (row.both! > best.found) best = { cutoff, found: row.both! };
  }
  return best.cutoff;
}
