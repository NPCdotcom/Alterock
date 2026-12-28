import { createHash, randomUUID } from "node:crypto";
import { cosine, type Embed } from "../ai/azure-openai-embeddings.js";
import { mayUseProductFile } from "../catalog/product-source-access.js";
import type { KnowledgeGenerationRepository } from "../knowledge/types.js";
import {
  labelledEvidenceText,
  resolveDocumentShareVisibility,
  type SourceOf,
} from "../retrieval/search-documents-by-labels.js";
import type {
  KnowledgeDocumentRecord,
  KnowledgeDocumentRepository,
} from "../retrieval/types.js";
import { resolveActiveTaxonomyKey } from "../taxonomy/resolve-active-key.js";
import {
  taxonomyHomeKey,
  type TaxonomyHomeKey,
  type TaxonomyRepository,
} from "../taxonomy/types.js";
import type {
  DocumentVector,
  LabelCandidate,
  LabelSuggestionRepository,
  PendingInquiry,
} from "./types.js";

/** Both decided before any real inquiry was measured; see label-vector-production.md. */
export const SUGGESTION_CUTOFF = 0.35;
export const MAX_SUGGESTED = 2;

const MAX_INQUIRIES = 10;
const MAX_DOCUMENTS = 50;
const MAX_CANDIDATES = 10;
const MAX_QUESTION_CHARS = 4_000;

/** What a person would be shown. */
export const suggestedOf = (candidates: LabelCandidate[]): string[] =>
  candidates
    .filter(({ score }) => score >= SUGGESTION_CUTOFF)
    .slice(0, MAX_SUGGESTED)
    .map(({ labelKey }) => labelKey);

export type RecordLabelSuggestionsResult =
  | { kind: "idle" }
  /** More documents than one run takes; the inquiries wait for the next one. */
  | { kind: "preparing"; vectors: number }
  | { kind: "recorded"; inquiries: number; vectors: number };

/**
 * One small step: notes which labels closeness would add to inquiries that wait
 * for a person. Nothing reads the notes but the count, so no answer changes.
 * Noted before the person decides: later, the decision would be known already.
 */
export async function recordLabelSuggestions(input: {
  suggestions: LabelSuggestionRepository;
  documents: KnowledgeDocumentRepository;
  generations: KnowledgeGenerationRepository;
  taxonomy: TaxonomyRepository;
  sourceOf: SourceOf;
  embed: Embed;
  /** Name of the embedding deployment. Vectors of another one are never compared. */
  model: string;
  now?: string;
}): Promise<RecordLabelSuggestionsResult> {
  const { suggestions, model } = input;
  const now = input.now ?? new Date().toISOString();
  const pending = await suggestions.listPending({ model, limit: MAX_INQUIRIES });
  if (!pending[0]) return { kind: "idle" };
  const home = taxonomyHomeKey(pending[0]);
  const inquiries = pending.filter((inquiry) => {
    const other = taxonomyHomeKey(inquiry);
    return other.tenantId === home.tenantId && other.homeId === home.homeId;
  });

  const { documents, names, activeKey } = await readHome(input, home);
  const texts = new Map(
    documents.map((document) => {
      const labels = labelsOf(document, activeKey).map((key) => names.get(key));
      return [
        document.documentId,
        `${labels.join("、")}: ${document.title}\n${labelledEvidenceText(document)}`,
      ];
    }),
  );
  const stored = await suggestions.listVectors(home);
  // Also of documents that may no longer be read, or have no label in use.
  const unused = stored.filter(({ documentId }) => !texts.has(documentId));
  if (unused.length > 0) {
    await suggestions.deleteVectors(unused.map(({ documentId }) => documentId));
  }
  const vectors = new Map(
    stored
      .filter(
        ({ documentId, textHash, ...vector }) =>
          vector.model === model &&
          texts.has(documentId) &&
          textHash === hashOf(texts.get(documentId)!),
      )
      .map(({ documentId, embedding }) => [documentId, embedding]),
  );
  const missing = [...texts].filter(([documentId]) => !vectors.has(documentId));
  const batch = missing.slice(0, MAX_DOCUMENTS);
  if (batch.length > 0) {
    const embeddings = await embedAll(input.embed, batch.map(([, text]) => text));
    const made: DocumentVector[] = batch.map(([documentId, text], index) => ({
      documentId,
      model,
      textHash: hashOf(text),
      embedding: embeddings[index]!,
    }));
    await suggestions.saveVectors(made, now);
    made.forEach(({ documentId, embedding }) => vectors.set(documentId, embedding));
  }
  // With only some of the documents, the notes would be worse than the real thing.
  if (missing.length > batch.length) {
    return { kind: "preparing", vectors: batch.length };
  }

  const questions = await embedAll(
    input.embed,
    inquiries.map(({ title, body }) => `${title}\n${body}`.slice(0, MAX_QUESTION_CHARS)),
  );
  for (const [index, inquiry] of inquiries.entries()) {
    await suggestions.saveSuggestion({
      suggestionId: randomUUID(),
      inquiryId: inquiry.inquiryId,
      tenantId: home.tenantId,
      homeId: home.homeId,
      model,
      proposed: inquiry.labelKeys,
      candidates: candidatesOf(inquiry, questions[index]!, documents, vectors, activeKey),
      labelsAt: inquiry.labelsAt,
      createdAt: now,
    });
  }
  return { kind: "recorded", inquiries: inquiries.length, vectors: batch.length };
}

type ActiveKey = (key: string) => string | null;

/** The labels in use, and the documents a search by label may find now. */
async function readHome(
  input: Pick<
    Parameters<typeof recordLabelSuggestions>[0],
    "documents" | "generations" | "taxonomy" | "sourceOf"
  >,
  home: TaxonomyHomeKey,
) {
  const [catalog, generation] = await Promise.all([
    input.taxonomy.getActiveCatalog(home),
    input.generations.getActiveGeneration(home, "label_index"),
  ]);
  const byKey = new Map(catalog?.labels.map((label) => [label.key, label]));
  const activeKey: ActiveKey = (key) => resolveActiveTaxonomyKey(key, byKey);
  const all = generation
    ? await input.documents.listVisibleDocuments({
        ...home,
        generationId: generation.generationId,
      })
    : [];
  const source = all.some((document) => document.source.type === "github")
    ? await input.sourceOf(home)
    : null;
  return {
    activeKey,
    names: new Map([...byKey].map(([key, label]) => [key, label.displayName || key])),
    documents: all.filter(
      (document) =>
        labelsOf(document, activeKey).length > 0 &&
        resolveDocumentShareVisibility({ viewerTenantId: home.tenantId, document }) &&
        (document.source.type !== "github" ||
          mayUseProductFile(document.source.url, source)),
    ),
  };
}

const labelsOf = (document: KnowledgeDocumentRecord, activeKey: ActiveKey) => [
  ...new Set(document.labelKeys.map(activeKey).filter((key) => key !== null)),
];

function candidatesOf(
  inquiry: PendingInquiry,
  question: number[] | null,
  documents: KnowledgeDocumentRecord[],
  vectors: Map<string, number[] | null>,
  activeKey: ActiveKey,
): LabelCandidate[] {
  if (!question) return [];
  const has = new Set(inquiry.labelKeys.map((key) => activeKey(key) ?? key));
  const best = new Map<string, LabelCandidate>();
  for (const document of documents) {
    const vector = vectors.get(document.documentId);
    // The approved reply to this very inquiry would give the answer away.
    if (!vector || document.source.externalId === inquiry.inquiryId) continue;
    const score = cosine(question, vector);
    for (const labelKey of labelsOf(document, activeKey)) {
      if (!has.has(labelKey) && score > (best.get(labelKey)?.score ?? -1)) {
        best.set(labelKey, { labelKey, score, documentId: document.documentId });
      }
    }
  }
  return [...best.values()]
    .sort((a, b) => b.score - a.score || (a.labelKey < b.labelKey ? -1 : 1))
    .slice(0, MAX_CANDIDATES);
}

const hashOf = (text: string) => createHash("sha256").update(text).digest("hex");

const isRefused = (error: unknown) =>
  error instanceof Error && error.message.includes("content_filter");

/** One refused text must not hold up the others for ever. */
async function embedAll(embed: Embed, texts: string[]): Promise<Array<number[] | null>> {
  try {
    return await embed(texts);
  } catch (error) {
    if (!isRefused(error)) throw error;
  }
  const vectors: Array<number[] | null> = [];
  for (const text of texts) {
    vectors.push(
      await embed([text]).then(
        ([vector]) => vector!,
        (error: unknown) => {
          if (isRefused(error)) return null;
          throw error;
        },
      ),
    );
  }
  return vectors;
}
