import {
  cosine,
  createEmbed as createEmbedOnce,
  type AzureOpenAIConfig,
  type Embed,
} from "@alterock/domain";
import type { MoreDocuments } from "./run.js";
import { MAX_ADDED, type Ranker, type SearchDocument } from "./search.js";

export { cosine, type Embed };

/** One busy moment must not end a trial of many minutes. */
export const createEmbed = (config: AzureOpenAIConfig) =>
  createEmbedOnce(config, { tries: 3 });

/** How close a document must be, chosen from the tuning questions on 2026-12-28. */
export const VECTOR_CUTOFF = 0.35;

const textOf = ({ title, body }: Omit<SearchDocument, "id">) =>
  `${title}\n${body}`;

/**
 * Documents are turned into vectors once, a question when it is asked, as a live
 * search would. `times` collects what each question took, in milliseconds.
 */
export function byMeaning(embed: Embed, times: number[] = []): Ranker {
  const known = new Map<string, number[]>();
  return async (question, documents) => {
    const missing = documents.filter((document) => !known.has(textOf(document)));
    if (missing.length > 0) {
      const vectors = await embed(missing.map(textOf));
      missing.forEach((document, index) =>
        known.set(textOf(document), vectors[index]!),
      );
    }
    const started = performance.now();
    const [asked] = await embed([textOf(question)]);
    const ranked = documents.map((document) => ({
      id: document.id,
      score: cosine(asked!, known.get(textOf(document))!),
    }));
    times.push(performance.now() - started);
    return ranked;
  };
}

/** The way to be compared: the best few by meaning that the labels did not find. */
export function moreByMeaning(embed: Embed, added: number[] = []): MoreDocuments {
  const rank = byMeaning(embed);
  return async (question, documents, found) => {
    const byId = new Map(documents.map((document) => [document.documentId, document]));
    const ranked = await rank(
      question,
      documents.map(({ documentId, title, body }) => ({ id: documentId, title, body })),
    );
    const more = ranked
      .filter(({ id, score }) => score >= VECTOR_CUTOFF && !found.has(id))
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_ADDED)
      .map(({ id }) => byId.get(id)!);
    added.push(more.length);
    return more;
  };
}
