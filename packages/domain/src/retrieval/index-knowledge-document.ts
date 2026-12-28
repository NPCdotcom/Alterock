import { ensureKnowledgeGeneration } from "../knowledge/ensure-knowledge-generation.js";
import type { KnowledgeGenerationRepository } from "../knowledge/types.js";
import { ensureTaxonomyCatalog } from "../taxonomy/ensure-taxonomy-catalog.js";
import type { TaxonomyRepository } from "../taxonomy/types.js";
import type {
  KnowledgeDocumentRecord,
  KnowledgeDocumentRepository,
  KnowledgeDocumentSource,
  KnowledgeShareScope,
} from "./types.js";

export type IndexKnowledgeDocumentResult =
  | { kind: "created"; document: KnowledgeDocumentRecord }
  | { kind: "updated"; document: KnowledgeDocumentRecord }
  | { kind: "rejected"; reason: string };

export function knowledgeDocumentNaturalKey(input: {
  tenantId: string;
  homeId: string;
  generationId: string;
  sourceType: KnowledgeDocumentSource["type"];
  externalId: string;
}): string {
  return `${input.tenantId}:${input.homeId}:${input.generationId}:${input.sourceType}:${input.externalId}`;
}

export async function indexKnowledgeDocument(input: {
  tenantId: string;
  homeId: string;
  title: string;
  body: string;
  labelKeys: string[];
  shareScope?: KnowledgeShareScope;
  sensitivity?: KnowledgeDocumentRecord["sensitivity"];
  source: KnowledgeDocumentSource & { externalId: string };
  repository: KnowledgeDocumentRepository;
  generationRepository: KnowledgeGenerationRepository;
  /** When set, labelKeys must be active in this home's taxonomy. */
  taxonomyRepository?: TaxonomyRepository;
  /** Defaults to active generation for the home. */
  generationId?: string;
  now?: string;
}): Promise<IndexKnowledgeDocumentResult> {
  if (!input.tenantId?.trim() || !input.homeId?.trim()) {
    return { kind: "rejected", reason: "tenantId and homeId are required" };
  }
  if (!input.title?.trim()) {
    return { kind: "rejected", reason: "title is required" };
  }
  if (!input.source.externalId?.trim()) {
    return { kind: "rejected", reason: "source.externalId is required" };
  }
  const labelKeys = [
    ...new Set(
      input.labelKeys
        .map((key) => key.trim())
        .filter((key) => key.length > 0),
    ),
  ];
  const isPage = input.source.type === "web" || input.source.type === "github";
  if (labelKeys.length === 0 && !isPage) {
    return { kind: "rejected", reason: "at least one labelKey is required" };
  }

  const home = {
    tenantId: input.tenantId.trim(),
    homeId: input.homeId.trim(),
  };
  const now = input.now ?? new Date().toISOString();

  if (input.taxonomyRepository) {
    const catalog = (
      await ensureTaxonomyCatalog({
        home,
        repository: input.taxonomyRepository,
        now,
      })
    ).catalog;
    const activeKeys = new Set(
      catalog.labels
        .filter((label) => label.status === "active")
        .map((label) => label.key),
    );
    const unknown = labelKeys.filter((key) => !activeKeys.has(key));
    if (unknown.length > 0) {
      return {
        kind: "rejected",
        reason: `labelKeys not in active taxonomy: ${unknown.join(", ")}`,
      };
    }
  }

  let generationId = input.generationId?.trim();
  if (generationId) {
    const generation = await input.generationRepository.getGeneration(generationId);
    if (!generation) {
      return { kind: "rejected", reason: `generation not found: ${generationId}` };
    }
    if (generation.tenantId !== home.tenantId || generation.homeId !== home.homeId) {
      return { kind: "rejected", reason: "generation does not belong to home" };
    }
    if (generation.state === "retired") {
      return { kind: "rejected", reason: "cannot index into a retired generation" };
    }
  } else {
    const ensured = await ensureKnowledgeGeneration({
      home,
      repository: input.generationRepository,
      now,
    });
    generationId = ensured.generation.generationId;
  }

  const naturalKey = knowledgeDocumentNaturalKey({
    tenantId: home.tenantId,
    homeId: home.homeId,
    generationId,
    sourceType: input.source.type,
    externalId: input.source.externalId.trim(),
  });

  const result = await input.repository.upsertDocument({
    naturalKey,
    tenantId: home.tenantId,
    homeId: home.homeId,
    generationId,
    title: input.title.trim(),
    body: input.body ?? "",
    labelKeys,
    shareScope: input.shareScope ?? "company",
    sensitivity: input.sensitivity ?? "internal",
    source: {
      type: input.source.type,
      externalId: input.source.externalId.trim(),
      url: input.source.url,
      title: input.source.title ?? input.title.trim(),
    },
    now,
  });

  return {
    kind: result.outcome,
    document: result.document,
  };
}
