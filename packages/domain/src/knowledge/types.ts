export type KnowledgeGenerationKind = "label_index";

export type KnowledgeGenerationState = "draft" | "active" | "retired";

export type KnowledgeHomeKey = {
  tenantId: string;
  /** Product home id, or `_company` when no product association. */
  homeId: string;
};

export type KnowledgeGenerationRecord = {
  generationId: string;
  tenantId: string;
  homeId: string;
  kind: KnowledgeGenerationKind;
  version: number;
  state: KnowledgeGenerationState;
  createdAt: string;
  updatedAt: string;
  activatedAt?: string;
};

export type KnowledgeGenerationRepository = {
  getActiveGeneration(
    home: KnowledgeHomeKey,
    kind?: KnowledgeGenerationKind,
  ): Promise<KnowledgeGenerationRecord | null>;
  getGeneration(
    generationId: string,
  ): Promise<KnowledgeGenerationRecord | null>;
  listGenerations(
    home: KnowledgeHomeKey,
    kind?: KnowledgeGenerationKind,
  ): Promise<KnowledgeGenerationRecord[]>;
  createGeneration(input: {
    home: KnowledgeHomeKey;
    kind: KnowledgeGenerationKind;
    version: number;
    state: KnowledgeGenerationState;
    now: string;
    activatedAt?: string;
  }): Promise<KnowledgeGenerationRecord>;
  /**
   * CAS-ish update by expected state. Returns null when generation missing or state mismatch.
   */
  saveGeneration(input: {
    generation: KnowledgeGenerationRecord;
    expectedState: KnowledgeGenerationState;
  }): Promise<KnowledgeGenerationRecord | null>;
  /**
   * Atomically retire the active generation and activate the target, so readers
   * never see a home without an active generation. Returns null, changing
   * nothing, when either state no longer matches.
   */
  switchActiveGeneration(input: {
    fromGenerationId: string;
    toGenerationId: string;
    expectedToState: "draft" | "retired";
    now: string;
  }): Promise<KnowledgeGenerationRecord | null>;
};

export function knowledgeHomeKey(input: {
  tenantId: string;
  productIds?: string[];
  homeId?: string;
}): KnowledgeHomeKey {
  if (input.homeId?.trim()) {
    return { tenantId: input.tenantId, homeId: input.homeId.trim() };
  }
  const productId = input.productIds?.find((id) => id.trim().length > 0);
  return {
    tenantId: input.tenantId,
    homeId: productId ?? "_company",
  };
}

export function knowledgeGenerationNaturalKey(input: {
  home: KnowledgeHomeKey;
  kind: KnowledgeGenerationKind;
  version: number;
}): string {
  return `${input.home.tenantId}:${input.home.homeId}:${input.kind}:v${input.version}`;
}
