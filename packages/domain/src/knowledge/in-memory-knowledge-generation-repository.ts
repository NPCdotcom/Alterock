import { randomUUID } from "node:crypto";
import type {
  KnowledgeGenerationKind,
  KnowledgeGenerationRecord,
  KnowledgeGenerationRepository,
  KnowledgeGenerationState,
  KnowledgeHomeKey,
} from "./types.js";

export class InMemoryKnowledgeGenerationRepository
  implements KnowledgeGenerationRepository
{
  readonly generations = new Map<string, KnowledgeGenerationRecord>();

  async getActiveGeneration(
    home: KnowledgeHomeKey,
    kind: KnowledgeGenerationKind = "label_index",
  ): Promise<KnowledgeGenerationRecord | null> {
    const active = [...this.generations.values()].find(
      (item) =>
        item.tenantId === home.tenantId &&
        item.homeId === home.homeId &&
        item.kind === kind &&
        item.state === "active",
    );
    return active ? this.#clone(active) : null;
  }

  async getGeneration(
    generationId: string,
  ): Promise<KnowledgeGenerationRecord | null> {
    const generation = this.generations.get(generationId);
    return generation ? this.#clone(generation) : null;
  }

  async listGenerations(
    home: KnowledgeHomeKey,
    kind: KnowledgeGenerationKind = "label_index",
  ): Promise<KnowledgeGenerationRecord[]> {
    return [...this.generations.values()]
      .filter(
        (item) =>
          item.tenantId === home.tenantId &&
          item.homeId === home.homeId &&
          item.kind === kind,
      )
      .sort((a, b) => b.version - a.version)
      .map((item) => this.#clone(item));
  }

  async createGeneration(input: {
    home: KnowledgeHomeKey;
    kind: KnowledgeGenerationKind;
    version: number;
    state: KnowledgeGenerationState;
    now: string;
    activatedAt?: string;
  }): Promise<KnowledgeGenerationRecord> {
    const record: KnowledgeGenerationRecord = {
      generationId: randomUUID(),
      tenantId: input.home.tenantId,
      homeId: input.home.homeId,
      kind: input.kind,
      version: input.version,
      state: input.state,
      createdAt: input.now,
      updatedAt: input.now,
      activatedAt: input.activatedAt,
    };
    this.generations.set(record.generationId, this.#clone(record));
    return this.#clone(record);
  }

  async saveGeneration(input: {
    generation: KnowledgeGenerationRecord;
    expectedState: KnowledgeGenerationState;
  }): Promise<KnowledgeGenerationRecord | null> {
    const current = this.generations.get(input.generation.generationId);
    if (!current || current.state !== input.expectedState) {
      return null;
    }
    const stored = this.#clone(input.generation);
    this.generations.set(stored.generationId, stored);
    return this.#clone(stored);
  }

  async switchActiveGeneration(input: {
    fromGenerationId: string;
    toGenerationId: string;
    expectedToState: "draft" | "retired";
    now: string;
  }): Promise<KnowledgeGenerationRecord | null> {
    const from = this.generations.get(input.fromGenerationId);
    const to = this.generations.get(input.toGenerationId);
    if (from?.state !== "active" || to?.state !== input.expectedToState) {
      return null;
    }
    this.generations.set(from.generationId, {
      ...from,
      state: "retired",
      updatedAt: input.now,
    });
    const activated: KnowledgeGenerationRecord = {
      ...to,
      state: "active",
      updatedAt: input.now,
      activatedAt: input.now,
    };
    this.generations.set(to.generationId, activated);
    return this.#clone(activated);
  }

  #clone(generation: KnowledgeGenerationRecord): KnowledgeGenerationRecord {
    return { ...generation };
  }
}
