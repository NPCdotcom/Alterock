import type { LabelSearchHit } from "../retrieval/types.js";

/** Test-only search hit with the fields the composers read. */
export function draftHit(documentId: string, score: number): LabelSearchHit {
  const title = `title ${documentId}`;
  const source = {
    type: "generated",
    externalId: documentId,
    title,
  } as const;
  return {
    document: {
      documentId,
      title,
      body: `body ${documentId}`,
      labelKeys: ["area.auth"],
      sensitivity: "internal",
      source,
    } as unknown as LabelSearchHit["document"],
    matchedLabels: ["area.auth"],
    score,
    citation: { documentId, title, source, excerpt: `body ${documentId}` },
    shareBasis: { scope: "company", reason: "company_share_default" },
  };
}
