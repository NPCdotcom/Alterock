import type { InquiryRecord } from "../intake/types.js";
import { ensureKnowledgeGeneration } from "../knowledge/ensure-knowledge-generation.js";
import type { KnowledgeGenerationRepository } from "../knowledge/types.js";
import type { KnowledgeDocumentRepository } from "../retrieval/types.js";
import { similarityScore, tokenizeForSimilarity } from "../retrieval/word-similarity.js";

export type PastQaLabelHintsDeps = {
  documents: KnowledgeDocumentRepository;
  generations: KnowledgeGenerationRepository;
};

export type PastQaLabelHint = {
  documentId: string;
  title: string;
  labelKeys: string[];
  score: number;
};

const DEFAULT_LIMIT = 5;
const MIN_SCORE = 0.2;

/**
 * Find similar past approved Q&A documents (source.type === "backlog")
 * in the active generation for this inquiry's home, excluding self.
 */
export async function findPastQaLabelHints(input: {
  inquiry: InquiryRecord;
  documentRepository: KnowledgeDocumentRepository;
  generationRepository: KnowledgeGenerationRepository;
  activeLabelKeys: Set<string>;
  limit?: number;
}): Promise<PastQaLabelHint[]> {
  const limit = Math.max(1, Math.min(20, input.limit ?? DEFAULT_LIMIT));
  const home = {
    tenantId: input.inquiry.tenantId,
    homeId: input.inquiry.productIds[0] ?? "_company",
  };
  const ensured = await ensureKnowledgeGeneration({
    home,
    repository: input.generationRepository,
  });
  const docs = await input.documentRepository.listVisibleDocuments({
    tenantId: home.tenantId,
    homeId: home.homeId,
    generationId: ensured.generation.generationId,
  });

  const queryTokens = tokenizeForSimilarity(
    `${input.inquiry.title}\n${input.inquiry.body}`,
  );
  if (queryTokens.size === 0) {
    return [];
  }

  const hints: PastQaLabelHint[] = [];
  for (const doc of docs) {
    if (doc.source.type !== "backlog") {
      continue;
    }
    if (doc.source.externalId === input.inquiry.inquiryId) {
      continue;
    }
    const labelKeys = doc.labelKeys.filter((key) =>
      input.activeLabelKeys.has(key),
    );
    if (labelKeys.length === 0) {
      continue;
    }
    const docTokens = tokenizeForSimilarity(`${doc.title}\n${doc.body}`);
    const score = similarityScore(queryTokens, docTokens);
    if (score < MIN_SCORE) {
      continue;
    }
    hints.push({
      documentId: doc.documentId,
      title: doc.title,
      labelKeys,
      score,
    });
  }

  hints.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.title.localeCompare(b.title);
  });

  return hints.slice(0, limit);
}

/** Hints are optional: a failed lookup must not stop classification. */
export async function findPastQaLabelHintsOrEmpty(
  input: Parameters<typeof findPastQaLabelHints>[0],
): Promise<PastQaLabelHint[]> {
  try {
    return await findPastQaLabelHints(input);
  } catch (error) {
    console.warn(
      "past Q&A label hints unavailable; classifying without them",
      error instanceof Error ? error.message : error,
    );
    return [];
  }
}
