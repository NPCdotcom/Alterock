import { ensureTaxonomyCatalog } from "../taxonomy/ensure-taxonomy-catalog.js";
import { resolveActiveTaxonomyKey } from "../taxonomy/resolve-active-key.js";
import type { TaxonomyRepository } from "../taxonomy/types.js";
import type { KnowledgeGenerationRepository } from "../knowledge/types.js";
import type {
  KnowledgeDocumentRecord,
  KnowledgeDocumentRepository,
} from "./types.js";

export type AlignGenerationDocumentLabelsResult =
  | {
      kind: "aligned";
      generationId: string;
      updated: number;
      unchanged: number;
      skipped: number;
      /** No active label remains; unreachable by search until relabeled. */
      skippedDocuments: Array<{
        documentId: string;
        title: string;
        labelKeys: string[];
      }>;
    }
  | { kind: "rejected"; reason: string };

export async function alignGenerationDocumentLabels(input: {
  generationId: string;
  documentRepository: KnowledgeDocumentRepository;
  generationRepository: KnowledgeGenerationRepository;
  taxonomyRepository: TaxonomyRepository;
  now?: string;
}): Promise<AlignGenerationDocumentLabelsResult> {
  const generation = await input.generationRepository.getGeneration(
    input.generationId,
  );
  if (!generation) {
    return {
      kind: "rejected",
      reason: `generation not found: ${input.generationId}`,
    };
  }
  if (generation.state !== "draft") {
    return {
      kind: "rejected",
      reason: `only draft generations can align labels (state=${generation.state})`,
    };
  }

  const now = input.now ?? new Date().toISOString();
  const catalog = (
    await ensureTaxonomyCatalog({
      home: { tenantId: generation.tenantId, homeId: generation.homeId },
      repository: input.taxonomyRepository,
      now,
    })
  ).catalog;
  const labelsByKey = new Map(catalog.labels.map((label) => [label.key, label]));
  const documents = await input.documentRepository.listVisibleDocuments({
    tenantId: generation.tenantId,
    homeId: generation.homeId,
    generationId: generation.generationId,
  });

  let updated = 0;
  let unchanged = 0;
  const skippedDocuments: Array<{
    documentId: string;
    title: string;
    labelKeys: string[];
  }> = [];
  for (const document of documents) {
    // A registered page has no labels and is found without them.
    if (document.labelKeys.length === 0) {
      unchanged += 1;
      continue;
    }
    const nextKeys = [
      ...new Set(
        document.labelKeys
          .map((key) => resolveActiveTaxonomyKey(key, labelsByKey))
          .filter((key): key is string => Boolean(key)),
      ),
    ];
    if (nextKeys.length === 0) {
      skippedDocuments.push({
        documentId: document.documentId,
        title: document.title,
        labelKeys: document.labelKeys,
      });
      continue;
    }
    if (
      nextKeys.length === document.labelKeys.length &&
      nextKeys.every((key, index) => key === document.labelKeys[index])
    ) {
      unchanged += 1;
      continue;
    }
    await rewriteDocumentLabels({
      document,
      labelKeys: nextKeys,
      repository: input.documentRepository,
      now,
    });
    updated += 1;
  }

  return {
    kind: "aligned",
    generationId: generation.generationId,
    updated,
    unchanged,
    skipped: skippedDocuments.length,
    skippedDocuments,
  };
}

async function rewriteDocumentLabels(input: {
  document: KnowledgeDocumentRecord;
  labelKeys: string[];
  repository: KnowledgeDocumentRepository;
  now: string;
}): Promise<void> {
  await input.repository.upsertDocument({
    naturalKey: input.document.naturalKey,
    tenantId: input.document.tenantId,
    homeId: input.document.homeId,
    generationId: input.document.generationId,
    title: input.document.title,
    body: input.document.body,
    labelKeys: input.labelKeys,
    shareScope: input.document.shareScope,
    sensitivity: input.document.sensitivity,
    source: input.document.source,
    now: input.now,
  });
}
