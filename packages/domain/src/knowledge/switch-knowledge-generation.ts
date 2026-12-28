import { ensureKnowledgeGeneration } from "./ensure-knowledge-generation.js";
import type {
  KnowledgeDocumentRecord,
  KnowledgeDocumentRepository,
} from "../retrieval/types.js";
import { ensureTaxonomyCatalog } from "../taxonomy/ensure-taxonomy-catalog.js";
import { resolveActiveTaxonomyKey } from "../taxonomy/resolve-active-key.js";
import type { TaxonomyRepository } from "../taxonomy/types.js";
import type {
  KnowledgeGenerationKind,
  KnowledgeGenerationRecord,
  KnowledgeGenerationRepository,
  KnowledgeHomeKey,
} from "./types.js";

export type CreateKnowledgeGenerationSuccessorResult =
  | { kind: "created"; generation: KnowledgeGenerationRecord }
  | { kind: "already_draft"; generation: KnowledgeGenerationRecord }
  | { kind: "rejected"; reason: string };

export type ActivateKnowledgeGenerationResult =
  | { kind: "activated"; generation: KnowledgeGenerationRecord }
  | { kind: "already_active"; generation: KnowledgeGenerationRecord }
  | { kind: "not_found"; generationId: string }
  | {
      kind: "incomplete";
      /** In the current active generation but not in the target. */
      missingTitles: string[];
      /** In the target, but without any active label. */
      unlabeledTitles: string[];
    }
  | { kind: "rejected"; reason: string };

export type RollbackKnowledgeGenerationResult =
  | { kind: "rolled_back"; generation: KnowledgeGenerationRecord }
  | { kind: "rejected"; reason: string };

export async function createKnowledgeGenerationSuccessor(input: {
  home: KnowledgeHomeKey;
  repository: KnowledgeGenerationRepository;
  kind?: KnowledgeGenerationKind;
  now?: string;
}): Promise<CreateKnowledgeGenerationSuccessorResult> {
  const kind = input.kind ?? "label_index";
  const ensured = await ensureKnowledgeGeneration({
    home: input.home,
    repository: input.repository,
    kind,
    now: input.now,
  });
  const listed = await input.repository.listGenerations(input.home, kind);
  const existingDraft = listed.find((item) => item.state === "draft");
  if (existingDraft) {
    return { kind: "already_draft", generation: existingDraft };
  }

  const maxVersion = listed.reduce(
    (max, item) => Math.max(max, item.version),
    ensured.generation.version,
  );
  const now = input.now ?? new Date().toISOString();
  const created = await input.repository.createGeneration({
    home: input.home,
    kind,
    version: maxVersion + 1,
    state: "draft",
    now,
  });
  return { kind: "created", generation: created };
}

function sourceKey(document: KnowledgeDocumentRecord): string {
  return `${document.source.type}:${document.source.externalId ?? ""}`;
}

async function findActivationGaps(input: {
  current: KnowledgeGenerationRecord;
  target: KnowledgeGenerationRecord;
  documentRepository: KnowledgeDocumentRepository;
  taxonomyRepository?: TaxonomyRepository;
}): Promise<{ missingTitles: string[]; unlabeledTitles: string[] }> {
  const home = {
    tenantId: input.target.tenantId,
    homeId: input.target.homeId,
  };
  const [currentDocs, targetDocs] = await Promise.all(
    [input.current, input.target].map((generation) =>
      input.documentRepository.listVisibleDocuments({
        ...home,
        generationId: generation.generationId,
      }),
    ),
  );
  const targetKeys = new Set(targetDocs!.map(sourceKey));
  const missingTitles = currentDocs!
    .filter((document) => !targetKeys.has(sourceKey(document)))
    .map((document) => document.title);

  let unlabeledTitles: string[] = [];
  if (input.taxonomyRepository) {
    const { catalog } = await ensureTaxonomyCatalog({
      home,
      repository: input.taxonomyRepository,
    });
    const labelsByKey = new Map(
      catalog.labels.map((label) => [label.key, label]),
    );
    unlabeledTitles = targetDocs!
      .filter(
        (document) =>
          // A registered page has no labels and is found without them.
          document.labelKeys.length > 0 &&
          !document.labelKeys.some((key) =>
            resolveActiveTaxonomyKey(key, labelsByKey),
          ),
      )
      .map((document) => document.title);
  }
  return { missingTitles, unlabeledTitles };
}

export async function activateKnowledgeGeneration(input: {
  generationId: string;
  repository: KnowledgeGenerationRepository;
  /** When set, refuse to activate a generation that would lose documents. */
  documentRepository?: KnowledgeDocumentRepository;
  taxonomyRepository?: TaxonomyRepository;
  /** Activate even when documents would become unreachable. */
  force?: boolean;
  now?: string;
}): Promise<ActivateKnowledgeGenerationResult> {
  const target = await input.repository.getGeneration(input.generationId);
  if (!target) {
    return { kind: "not_found", generationId: input.generationId };
  }
  if (target.state === "active") {
    return { kind: "already_active", generation: target };
  }
  if (target.state !== "draft") {
    return {
      kind: "rejected",
      reason: `only draft generations can be activated (state=${target.state})`,
    };
  }

  const now = input.now ?? new Date().toISOString();
  const home = { tenantId: target.tenantId, homeId: target.homeId };
  const currentActive = await input.repository.getActiveGeneration(
    home,
    target.kind,
  );

  if (currentActive && input.documentRepository && !input.force) {
    const gaps = await findActivationGaps({
      current: currentActive,
      target,
      documentRepository: input.documentRepository,
      taxonomyRepository: input.taxonomyRepository,
    });
    if (gaps.missingTitles.length > 0 || gaps.unlabeledTitles.length > 0) {
      return { kind: "incomplete", ...gaps };
    }
  }

  const activated = currentActive
    ? await input.repository.switchActiveGeneration({
        fromGenerationId: currentActive.generationId,
        toGenerationId: target.generationId,
        expectedToState: "draft",
        now,
      })
    : await input.repository.saveGeneration({
        expectedState: "draft",
        generation: {
          ...target,
          state: "active",
          updatedAt: now,
          activatedAt: now,
        },
      });
  if (!activated) {
    return {
      kind: "rejected",
      reason: "failed to activate draft generation (state race)",
    };
  }
  return { kind: "activated", generation: activated };
}

export async function rollbackKnowledgeGeneration(input: {
  home: KnowledgeHomeKey;
  repository: KnowledgeGenerationRepository;
  kind?: KnowledgeGenerationKind;
  /** Optional explicit target; defaults to highest-version retired. */
  generationId?: string;
  now?: string;
}): Promise<RollbackKnowledgeGenerationResult> {
  const kind = input.kind ?? "label_index";
  const listed = await input.repository.listGenerations(input.home, kind);
  const currentActive = listed.find((item) => item.state === "active");
  if (!currentActive) {
    return { kind: "rejected", reason: "no active generation to roll back from" };
  }

  let target = input.generationId
    ? listed.find((item) => item.generationId === input.generationId)
    : listed
        .filter(
          (item) =>
            item.state === "retired" && item.version < currentActive.version,
        )
        .sort((a, b) => b.version - a.version)[0];

  if (!target) {
    return {
      kind: "rejected",
      reason: input.generationId
        ? `rollback target not found: ${input.generationId}`
        : "no retired generation available for rollback",
    };
  }
  if (target.state === "active") {
    return {
      kind: "rejected",
      reason: "rollback target is already active",
    };
  }
  if (target.state !== "retired") {
    return {
      kind: "rejected",
      reason: `rollback target must be retired (state=${target.state})`,
    };
  }

  const now = input.now ?? new Date().toISOString();
  const restored = await input.repository.switchActiveGeneration({
    fromGenerationId: currentActive.generationId,
    toGenerationId: target.generationId,
    expectedToState: "retired",
    now,
  });
  if (!restored) {
    return {
      kind: "rejected",
      reason: "failed to restore retired generation (state race)",
    };
  }
  return { kind: "rolled_back", generation: restored };
}
