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

export function tokenizeForSimilarity(text: string): Set<string> {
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
export function similarityScore(queryTokens: Set<string>, docTokens: Set<string>): number {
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
