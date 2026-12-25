import type { AnswerDraftRecord, AnswerDraftRepository } from "../draft/types.js";
import type { InquiryRecord, IntakeWorkerRepository } from "../intake/types.js";
import type { KnowledgeGenerationRepository } from "../knowledge/types.js";
import { ensureTaxonomyCatalog } from "../taxonomy/ensure-taxonomy-catalog.js";
import { resolveActiveTaxonomyKey } from "../taxonomy/resolve-active-key.js";
import type { TaxonomyRepository } from "../taxonomy/types.js";
import { indexKnowledgeDocument } from "./index-knowledge-document.js";
import type {
  KnowledgeDocumentRecord,
  KnowledgeDocumentRepository,
} from "./types.js";

export type PromoteApprovedAnswerToKnowledgeResult =
  | {
      kind: "promoted";
      document: KnowledgeDocumentRecord;
      outcome: "created" | "updated";
    }
  | { kind: "not_found"; draftId: string }
  | { kind: "not_approved"; draftId: string; status: string }
  | { kind: "inquiry_not_found"; inquiryId: string }
  | { kind: "rejected"; reason: string };

const SEGMENT_PREFIX = {
  fact: "",
  inference: "（推測）",
  missing: "（不足情報）",
} as const;

/** Answer first and in plain prose: reviewers and drafts quote its start as is. */
export function composeApprovedQaKnowledgeBody(input: {
  inquiry: InquiryRecord;
  draft: AnswerDraftRecord;
}): string {
  const answers = input.draft.segments
    .map((segment) => `${SEGMENT_PREFIX[segment.kind]}${segment.text}`)
    .join("\n");
  return [
    answers || "(none)",
    "",
    `質問: ${input.inquiry.title}`,
    input.inquiry.body.trim() || "(empty)",
    "",
    `Issue: ${input.inquiry.issueKey}`,
    `Approved by: ${input.draft.decidedBy ?? "unknown"}`,
  ].join("\n");
}

export async function promoteApprovedAnswerToKnowledge(input: {
  draftId: string;
  draftRepository: AnswerDraftRepository;
  inquiryRepository: IntakeWorkerRepository;
  documentRepository: KnowledgeDocumentRepository;
  generationRepository: KnowledgeGenerationRepository;
  taxonomyRepository?: TaxonomyRepository;
  now?: string;
}): Promise<PromoteApprovedAnswerToKnowledgeResult> {
  if (!input.draftId?.trim()) {
    return { kind: "rejected", reason: "draftId is required" };
  }
  const draft = await input.draftRepository.getDraft(input.draftId);
  if (!draft) {
    return { kind: "not_found", draftId: input.draftId };
  }
  if (draft.status !== "approved") {
    return {
      kind: "not_approved",
      draftId: draft.draftId,
      status: draft.status,
    };
  }
  const inquiry = await input.inquiryRepository.getInquiry(draft.inquiryId);
  if (!inquiry) {
    return { kind: "inquiry_not_found", inquiryId: draft.inquiryId };
  }
  if (inquiry.labelConfirmationStatus !== "confirmed") {
    return { kind: "rejected", reason: "inquiry labels are not confirmed" };
  }
  const home = {
    tenantId: inquiry.tenantId,
    homeId: inquiry.productIds[0] ?? "_company",
  };
  let labelKeys = inquiry.labels
    .map((label) => label.labelKey.trim())
    .filter(Boolean);
  if (labelKeys.length === 0) {
    return { kind: "rejected", reason: "confirmed inquiry has no labels" };
  }
  if (input.taxonomyRepository) {
    const { catalog } = await ensureTaxonomyCatalog({
      home,
      repository: input.taxonomyRepository,
      now: input.now,
    });
    const labelsByKey = new Map(
      catalog.labels.map((label) => [label.key, label]),
    );
    const confirmedKeys = labelKeys;
    labelKeys = confirmedKeys
      .map((key) => resolveActiveTaxonomyKey(key, labelsByKey))
      .filter((key): key is string => key !== null);
    if (labelKeys.length === 0) {
      return {
        kind: "rejected",
        reason: `no active label left for: ${confirmedKeys.join(", ")}`,
      };
    }
  }

  const document = {
    ...home,
    title: `${inquiry.issueKey} · ${inquiry.title}`,
    body: composeApprovedQaKnowledgeBody({ inquiry, draft }),
    labelKeys,
    source: {
      type: "backlog" as const,
      externalId: inquiry.inquiryId,
      url: inquiry.sourceUrl,
      title: inquiry.title,
    },
    repository: input.documentRepository,
    generationRepository: input.generationRepository,
    taxonomyRepository: input.taxonomyRepository,
    now: input.now,
  };
  const indexed = await indexKnowledgeDocument(document);
  if (indexed.kind === "rejected") {
    return { kind: "rejected", reason: indexed.reason };
  }

  // Keep a generation being prepared (or just switched to) in step, so the Q&A
  // does not disappear from search after activation.
  const generations = await input.generationRepository.listGenerations(home);
  for (const generation of generations) {
    if (
      generation.state === "retired" ||
      generation.generationId === indexed.document.generationId
    ) {
      continue;
    }
    const copied = await indexKnowledgeDocument({
      ...document,
      generationId: generation.generationId,
    });
    if (copied.kind === "rejected") {
      return { kind: "rejected", reason: copied.reason };
    }
  }
  return {
    kind: "promoted",
    document: indexed.document,
    outcome: indexed.kind,
  };
}
