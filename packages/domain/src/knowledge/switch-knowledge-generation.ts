import { ensureKnowledgeGeneration } from "./ensure-knowledge-generation.js";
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

export async function activateKnowledgeGeneration(input: {
  generationId: string;
  repository: KnowledgeGenerationRepository;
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

  if (currentActive && currentActive.generationId !== target.generationId) {
    const retired = await input.repository.saveGeneration({
      expectedState: "active",
      generation: {
        ...currentActive,
        state: "retired",
        updatedAt: now,
      },
    });
    if (!retired) {
      return {
        kind: "rejected",
        reason: "failed to retire current active generation",
      };
    }
  }

  const activated = await input.repository.saveGeneration({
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
  const retiredCurrent = await input.repository.saveGeneration({
    expectedState: "active",
    generation: {
      ...currentActive,
      state: "retired",
      updatedAt: now,
    },
  });
  if (!retiredCurrent) {
    return {
      kind: "rejected",
      reason: "failed to retire current active generation",
    };
  }

  const restored = await input.repository.saveGeneration({
    expectedState: "retired",
    generation: {
      ...target,
      state: "active",
      updatedAt: now,
      activatedAt: now,
    },
  });
  if (!restored) {
    return {
      kind: "rejected",
      reason: "failed to restore retired generation (state race)",
    };
  }
  return { kind: "rolled_back", generation: restored };
}
