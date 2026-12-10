import type { KnowledgeGenerationRepository } from "../knowledge/types.js";
import { knowledgeDocumentNaturalKey } from "./index-knowledge-document.js";
import type {
  KnowledgeDocumentRecord,
  KnowledgeDocumentRepository,
} from "./types.js";

export type ReindexDocumentsIntoGenerationResult =
  | {
      kind: "reindexed";
      sourceGenerationId: string;
      targetGenerationId: string;
      copied: number;
      updated: number;
    }
  | { kind: "rejected"; reason: string };

export async function reindexDocumentsIntoGeneration(input: {
  sourceGenerationId: string;
  targetGenerationId: string;
  documentRepository: KnowledgeDocumentRepository;
  generationRepository: KnowledgeGenerationRepository;
  now?: string;
}): Promise<ReindexDocumentsIntoGenerationResult> {
  const source = await input.generationRepository.getGeneration(
    input.sourceGenerationId,
  );
  if (!source) {
    return {
      kind: "rejected",
      reason: `source generation not found: ${input.sourceGenerationId}`,
    };
  }
  const target = await input.generationRepository.getGeneration(
    input.targetGenerationId,
  );
  if (!target) {
    return {
      kind: "rejected",
      reason: `target generation not found: ${input.targetGenerationId}`,
    };
  }
  if (target.state !== "draft") {
    return {
      kind: "rejected",
      reason: `target generation must be draft (state=${target.state})`,
    };
  }
  if (
    source.tenantId !== target.tenantId ||
    source.homeId !== target.homeId ||
    source.kind !== target.kind
  ) {
    return {
      kind: "rejected",
      reason: "source and target generations must share home and kind",
    };
  }

  const now = input.now ?? new Date().toISOString();
  const sourceDocs = await input.documentRepository.listVisibleDocuments({
    tenantId: source.tenantId,
    homeId: source.homeId,
    generationId: source.generationId,
  });

  let copied = 0;
  let updated = 0;
  for (const document of sourceDocs) {
    const result = await copyDocumentIntoGeneration({
      document,
      targetGenerationId: target.generationId,
      repository: input.documentRepository,
      now,
    });
    if (result.outcome === "created") {
      copied += 1;
    } else {
      updated += 1;
    }
  }

  return {
    kind: "reindexed",
    sourceGenerationId: source.generationId,
    targetGenerationId: target.generationId,
    copied,
    updated,
  };
}

async function copyDocumentIntoGeneration(input: {
  document: KnowledgeDocumentRecord;
  targetGenerationId: string;
  repository: KnowledgeDocumentRepository;
  now: string;
}): Promise<{ outcome: "created" | "updated"; document: KnowledgeDocumentRecord }> {
  const externalId = input.document.source.externalId;
  if (!externalId) {
    throw new Error(`document ${input.document.documentId} missing source.externalId`);
  }
  const naturalKey = knowledgeDocumentNaturalKey({
    tenantId: input.document.tenantId,
    homeId: input.document.homeId,
    generationId: input.targetGenerationId,
    sourceType: input.document.source.type,
    externalId,
  });
  return input.repository.upsertDocument({
    naturalKey,
    tenantId: input.document.tenantId,
    homeId: input.document.homeId,
    generationId: input.targetGenerationId,
    title: input.document.title,
    body: input.document.body,
    labelKeys: input.document.labelKeys,
    shareScope: input.document.shareScope,
    sensitivity: input.document.sensitivity,
    source: { ...input.document.source },
    now: input.now,
  });
}
