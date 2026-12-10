import type {
  KnowledgeGenerationKind,
  KnowledgeGenerationRecord,
  KnowledgeGenerationRepository,
  KnowledgeHomeKey,
} from "./types.js";

export type EnsureKnowledgeGenerationResult =
  | { kind: "created"; generation: KnowledgeGenerationRecord }
  | { kind: "existing"; generation: KnowledgeGenerationRecord };

export async function ensureKnowledgeGeneration(input: {
  home: KnowledgeHomeKey;
  repository: KnowledgeGenerationRepository;
  kind?: KnowledgeGenerationKind;
  now?: string;
}): Promise<EnsureKnowledgeGenerationResult> {
  const kind = input.kind ?? "label_index";
  const existing = await input.repository.getActiveGeneration(input.home, kind);
  if (existing) {
    return { kind: "existing", generation: existing };
  }

  const now = input.now ?? new Date().toISOString();
  const created = await input.repository.createGeneration({
    home: input.home,
    kind,
    version: 1,
    state: "active",
    now,
    activatedAt: now,
  });
  return { kind: "created", generation: created };
}
