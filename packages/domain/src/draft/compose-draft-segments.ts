import { randomUUID } from "node:crypto";
import type { InquiryRecord } from "../intake/types.js";
import { isReferenceHit } from "../retrieval/search-documents-by-labels.js";
import type { LabelSearchHit } from "../retrieval/types.js";
import type { AnswerDraftSegment } from "./types.js";

/** Deterministic mock composer — no LLM. */
export function composeDraftSegments(input: {
  inquiry: InquiryRecord;
  hits: LabelSearchHit[];
}): AnswerDraftSegment[] {
  const segments: AnswerDraftSegment[] = [];
  // Nothing here can tell whether a page helps, so none is used.
  const hits = input.hits.filter((hit) => !isReferenceHit(hit));

  for (const hit of hits) {
    segments.push({
      segmentId: randomUUID(),
      kind: "fact",
      text: `根拠「${hit.citation.title}」より: ${hit.citation.excerpt}`,
      citationDocumentIds: [hit.document.documentId],
    });
  }

  segments.push({
    segmentId: randomUUID(),
    kind: "inference",
    text: `推定: 問い合わせ「${input.inquiry.title}」はラベル ${input.inquiry.labels
      .map((label) => label.labelKey)
      .join(", ")} に関連し、上記根拠の手順で対応できる可能性が高い。`,
    citationDocumentIds: hits.map((hit) => hit.document.documentId),
  });

  if (hits.length === 0) {
    segments.push({
      segmentId: randomUUID(),
      kind: "missing",
      text: "不足: 採用できる根拠文書が見つかりませんでした。追加ナレッジの索引またはラベル見直しが必要です。",
      citationDocumentIds: [],
    });
  } else if (
    !input.inquiry.labels.some((label) =>
      hits.some((hit) => hit.matchedLabels.includes(label.labelKey)),
    )
  ) {
    segments.push({
      segmentId: randomUUID(),
      kind: "missing",
      text: "不足: 確定ラベルと一致する根拠が十分ではありません。",
      citationDocumentIds: [],
    });
  }

  return segments;
}
