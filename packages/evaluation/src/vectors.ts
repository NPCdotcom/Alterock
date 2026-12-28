import type { AzureOpenAIConfig } from "@alterock/domain";
import type { MoreDocuments } from "./run.js";
import { MAX_ADDED, type Ranker, type SearchDocument } from "./search.js";

/** Turns texts into vectors, in the same order. */
export type Embed = (texts: string[]) => Promise<number[][]>;

/** How close a document must be, chosen from the tuning questions on 2026-12-28. */
export const VECTOR_CUTOFF = 0.35;

const BATCH = 50;
const TIMEOUT_MS = 30_000;
const TRIES = 3;

const isBusy = (status: number) => status === 429 || status >= 500;

export function createEmbed(config: AzureOpenAIConfig): Embed {
  const url = `${config.endpoint.replace(/\/$/, "")}/openai/deployments/${encodeURIComponent(config.deployment)}/embeddings?api-version=${encodeURIComponent(config.apiVersion ?? "2024-10-21")}`;
  return async (texts) => {
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += BATCH) {
      const input = texts.slice(start, start + BATCH);
      const send = () =>
        fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "api-key": config.apiKey },
          body: JSON.stringify({ input }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      let response = await send();
      // One busy moment must not end a trial of many minutes.
      for (let tried = 1; tried < TRIES && isBusy(response.status); tried += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5_000 * tried));
        response = await send();
      }
      if (!response.ok) throw new Error(`embeddings http ${response.status}`);
      const { data } = (await response.json()) as {
        data: Array<{ index: number; embedding: number[] }>;
      };
      if (data.length !== input.length) throw new Error("embeddings are incomplete");
      for (const { index, embedding } of data) vectors[start + index] = embedding;
    }
    return vectors;
  };
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let lengthA = 0;
  let lengthB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i]! * b[i]!;
    lengthA += a[i]! ** 2;
    lengthB += b[i]! ** 2;
  }
  return dot / (Math.sqrt(lengthA * lengthB) || 1);
}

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
