import type { InquiryRecord } from "../intake/types.js";
import type { KnowledgeDocumentRecord } from "../retrieval/types.js";
import type { AnswerLesson } from "./answer-lessons.js";
import type {
  AnswerDraftHistoryRecord,
  AnswerDraftRecord,
  ReviewCommentRecord,
} from "./types.js";

export type ProductData = {
  /** Names of products, repositories and projects. */
  names: string[];
  /** Everything written about or for a product. */
  texts: string[];
};

export type ProductDataFinding = {
  kind: "url" | "email" | "name" | "code" | "copied";
  /** The part of the lesson, never the text of the product. */
  found: string;
};

/** Collects what a lesson must not contain. Public official pages may be. */
export function productDataOf(input: {
  products: Array<{
    productId: string;
    displayName: string;
    githubRepository?: string;
    sourceAccess?: { repository: string };
  }>;
  inquiries: InquiryRecord[];
  documents: KnowledgeDocumentRecord[];
  history: AnswerDraftHistoryRecord[];
  drafts: AnswerDraftRecord[];
  comments: ReviewCommentRecord[];
}): ProductData {
  const repositories = [
    ...input.products.flatMap((product) => [
      product.githubRepository,
      product.sourceAccess?.repository,
    ]),
    ...input.inquiries.map((inquiry) => inquiry.githubTarget?.repository),
  ].flatMap((repository) =>
    repository ? [repository, repository.split("/").at(-1)!] : [],
  );
  const names = [
    ...input.products.flatMap(({ productId, displayName }) => [
      productId,
      displayName,
    ]),
    ...repositories,
    ...input.inquiries.map((inquiry) => inquiry.projectKey),
  ].map((name) => name.trim());
  return {
    names: [...new Set(names.filter((name) => name.length >= 2))],
    texts: [
      ...input.inquiries.flatMap(({ title, body }) => [title, body]),
      ...input.documents
        .filter(({ source }) => source.type !== "web")
        .flatMap(({ title, body }) => [title, body]),
      ...[...input.history.map(({ draft }) => draft), ...input.drafts].flatMap(
        (draft) => [
          draft.decisionNote ?? "",
          ...draft.segments.map(({ text }) => text),
        ],
      ),
      ...input.comments.map(({ body }) => body),
    ],
  };
}

const plain = (text: string) => text.normalize("NFKC").toLowerCase();
const packed = (text: string) => plain(text).replace(/\s+/g, "");

/** Japanese says much in few letters, English needs more. */
const COPIED_JAPANESE = 12;
const COPIED_ENGLISH = 30;

/** Names of keys, settings and codes: capitals only, or a digit, "_" or capital inside. */
const CODE_WORD = /\b[A-Z]{5,}\b|[A-Za-z][A-Za-z0-9_-]*(?:[0-9_]|[a-z][A-Z])[A-Za-z0-9_-]*/g;

/**
 * Finds what a machine can find. It cannot see everything, so a person still
 * has to read a lesson before it is used or handed on.
 */
export function findProductData(
  lesson: Pick<AnswerLesson, "title" | "text">,
  data: ProductData,
): ProductDataFinding[] {
  const text = `${lesson.title}\n${lesson.text}`.normalize("NFKC");
  const findings: ProductDataFinding[] = [];
  const add = (kind: ProductDataFinding["kind"], found: string) => {
    if (!findings.some((item) => item.kind === kind && item.found === found)) {
      findings.push({ kind, found });
    }
  };
  for (const [url] of text.matchAll(/(?:https?:\/\/|www\.)\S+/gi)) add("url", url);
  for (const [mail] of text.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) {
    add("email", mail);
  }
  for (const name of data.names) {
    if (hasWord(plain(text), plain(name))) add("name", name);
  }
  const texts = data.texts.map(plain);
  for (const [word] of text.matchAll(CODE_WORD)) {
    if (word.length >= 4 && texts.some((item) => hasWord(item, plain(word)))) {
      add("code", word);
    }
  }
  const sources = data.texts.map(packed);
  for (const part of [lesson.title, lesson.text].map(packed)) {
    const copied =
      longestCopied(part, sources, COPIED_JAPANESE, (piece) =>
        /[^\x00-\x7f]/.test(piece),
      ) ?? longestCopied(part, sources, COPIED_ENGLISH, () => true);
    if (copied) add("copied", copied);
  }
  return findings;
}

/** "ts" is not in "steps"; Japanese has no spaces, so it is found anywhere. */
function hasWord(text: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const start = /^[a-z0-9]/.test(word) ? "(?<![a-z0-9])" : "";
  const end = /[a-z0-9]$/.test(word) ? "(?![a-z0-9])" : "";
  return new RegExp(`${start}${escaped}${end}`).test(text);
}

function longestCopied(
  part: string,
  sources: string[],
  least: number,
  counts: (piece: string) => boolean,
): string | undefined {
  for (let start = 0; start + least <= part.length; start += 1) {
    let piece = part.slice(start, start + least);
    if (!counts(piece)) continue;
    const source = sources.find((item) => item.includes(piece));
    if (!source) continue;
    while (
      start + piece.length < part.length &&
      source.includes(part.slice(start, start + piece.length + 1))
    ) {
      piece = part.slice(start, start + piece.length + 1);
    }
    return piece;
  }
  return undefined;
}
