import type { InquiryRecord } from "../intake/types.js";
import { ensureKnowledgeGeneration } from "../knowledge/ensure-knowledge-generation.js";
import type { KnowledgeGenerationRepository } from "../knowledge/types.js";
import type { KnowledgeDocumentRepository } from "../retrieval/types.js";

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
const MIN_SHARED_TOKENS = 2;

/** Request boilerplate that says nothing about the topic. */
const BOILERPLATE_TOKENS = new Set([
  "世話", "手数", "確認", "方法", "対応", "原因", "問題", "質問", "回答",
  "今回", "以下", "場合", "可能", "必要", "連絡", "先週", "先月", "本日",
  "変更", "設定", "利用", "使用", "管理", "画面",
  "re", "issue", "approved", "by", "fact", "inference", "missing",
  "the", "is", "are", "to", "of", "in", "on", "and", "or", "for", "it",
  "we", "you", "can", "how", "do", "not", "please", "with", "this", "that",
]);

function tokenizeForSimilarity(text: string): Set<string> {
  const normalized = text.toLowerCase().trim();
  const tokens = new Set<string>();
  if (!normalized) {
    return tokens;
  }

  // ASCII words (length >= 2)
  const asciiMatches = normalized.match(/[a-z0-9][a-z0-9._-]{1,}/g) ?? [];
  for (const word of asciiMatches) {
    if (!BOILERPLATE_TOKENS.has(word)) {
      tokens.add(word);
    }
  }

  // Katakana / kanji 2-grams. Hiragana is skipped: it is mostly grammar and
  // polite phrases, which made unrelated inquiries look similar.
  const cjkRuns =
    normalized.match(/[\u30a0-\u30ff\u3400-\u9fff\uf900-\ufaff]+/g) ?? [];
  for (const run of cjkRuns) {
    for (let i = 0; i < run.length - 1; i++) {
      const token = run.slice(i, i + 2);
      if (!BOILERPLATE_TOKENS.has(token)) {
        tokens.add(token);
      }
    }
  }

  return tokens;
}

/** Cosine similarity, so long documents do not match everything. */
function similarityScore(queryTokens: Set<string>, docTokens: Set<string>): number {
  if (queryTokens.size === 0 || docTokens.size === 0) {
    return 0;
  }
  let overlap = 0;
  for (const token of queryTokens) {
    if (docTokens.has(token)) {
      overlap++;
    }
  }
  if (overlap < MIN_SHARED_TOKENS) {
    return 0;
  }
  return overlap / Math.sqrt(queryTokens.size * docTokens.size);
}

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
