import type {
  AnswerReflectionRecord,
  AnswerReflectionRepository,
  AnswerReflectionTarget,
} from "./types.js";

export class InMemoryAnswerReflectionRepository
  implements AnswerReflectionRepository
{
  readonly reflections = new Map<string, AnswerReflectionRecord>();
  readonly byNaturalKey = new Map<string, string>();
  readonly latestByDraftTarget = new Map<string, string>();

  async getByNaturalKey(
    naturalKey: string,
  ): Promise<AnswerReflectionRecord | null> {
    const id = this.byNaturalKey.get(naturalKey);
    if (!id) {
      return null;
    }
    return this.#get(id);
  }

  async getLatestForDraft(
    draftId: string,
    target?: AnswerReflectionTarget,
  ): Promise<AnswerReflectionRecord | null> {
    if (target) {
      const id = this.latestByDraftTarget.get(`${draftId}:${target}`);
      if (!id) {
        return null;
      }
      return this.#get(id);
    }
    const candidates = [...this.reflections.values()].filter(
      (item) => item.draftId === draftId,
    );
    if (candidates.length === 0) {
      return null;
    }
    candidates.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return this.#clone(candidates[0]!);
  }

  async createReflection(
    reflection: AnswerReflectionRecord,
  ): Promise<AnswerReflectionRecord> {
    const stored = this.#clone(reflection);
    this.reflections.set(stored.reflectionId, stored);
    this.byNaturalKey.set(stored.naturalKey, stored.reflectionId);
    this.latestByDraftTarget.set(
      `${stored.draftId}:${stored.target}`,
      stored.reflectionId,
    );
    return this.#clone(stored);
  }

  async saveReflection(
    reflection: AnswerReflectionRecord,
  ): Promise<AnswerReflectionRecord | null> {
    if (!this.reflections.has(reflection.reflectionId)) {
      return null;
    }
    const stored = this.#clone(reflection);
    this.reflections.set(stored.reflectionId, stored);
    this.byNaturalKey.set(stored.naturalKey, stored.reflectionId);
    this.latestByDraftTarget.set(
      `${stored.draftId}:${stored.target}`,
      stored.reflectionId,
    );
    return this.#clone(stored);
  }

  async #get(reflectionId: string): Promise<AnswerReflectionRecord | null> {
    const reflection = this.reflections.get(reflectionId);
    return reflection ? this.#clone(reflection) : null;
  }

  #clone(reflection: AnswerReflectionRecord): AnswerReflectionRecord {
    return { ...reflection };
  }
}
