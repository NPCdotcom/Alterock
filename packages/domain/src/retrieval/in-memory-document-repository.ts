import { randomUUID } from "node:crypto";
import type {
  KnowledgeDocumentRecord,
  KnowledgeDocumentRepository,
  KnowledgeDocumentSource,
  KnowledgeShareScope,
} from "./types.js";

export class InMemoryKnowledgeDocumentRepository
  implements KnowledgeDocumentRepository
{
  readonly documents = new Map<string, KnowledgeDocumentRecord>();
  readonly byNaturalKey = new Map<string, string>();

  async getByNaturalKey(
    naturalKey: string,
  ): Promise<KnowledgeDocumentRecord | null> {
    const id = this.byNaturalKey.get(naturalKey);
    if (!id) {
      return null;
    }
    return this.#clone(this.documents.get(id)!);
  }

  async getById(documentId: string): Promise<KnowledgeDocumentRecord | null> {
    const document = this.documents.get(documentId);
    return document ? this.#clone(document) : null;
  }

  async upsertDocument(input: {
    naturalKey: string;
    tenantId: string;
    homeId: string;
    generationId: string;
    title: string;
    body: string;
    labelKeys: string[];
    shareScope: KnowledgeShareScope;
    sensitivity: KnowledgeDocumentRecord["sensitivity"];
    source: KnowledgeDocumentSource;
    now: string;
  }): Promise<{ outcome: "created" | "updated"; document: KnowledgeDocumentRecord }> {
    const existingId = this.byNaturalKey.get(input.naturalKey);
    if (existingId) {
      const current = this.documents.get(existingId)!;
      const updated: KnowledgeDocumentRecord = {
        ...current,
        title: input.title,
        body: input.body,
        labelKeys: [...input.labelKeys],
        shareScope: input.shareScope,
        sensitivity: input.sensitivity,
        source: { ...input.source },
        homeId: input.homeId,
        generationId: input.generationId,
        updatedAt: input.now,
      };
      this.documents.set(existingId, updated);
      return { outcome: "updated", document: this.#clone(updated) };
    }

    const document: KnowledgeDocumentRecord = {
      documentId: randomUUID(),
      naturalKey: input.naturalKey,
      tenantId: input.tenantId,
      homeId: input.homeId,
      generationId: input.generationId,
      title: input.title,
      body: input.body,
      labelKeys: [...input.labelKeys],
      shareScope: input.shareScope,
      sensitivity: input.sensitivity,
      source: { ...input.source },
      createdAt: input.now,
      updatedAt: input.now,
    };
    this.documents.set(document.documentId, document);
    this.byNaturalKey.set(document.naturalKey, document.documentId);
    return { outcome: "created", document: this.#clone(document) };
  }

  async deleteByNaturalKey(naturalKey: string): Promise<boolean> {
    const id = this.byNaturalKey.get(naturalKey);
    if (!id) {
      return false;
    }
    this.byNaturalKey.delete(naturalKey);
    return this.documents.delete(id);
  }

  async listVisibleDocuments(input: {
    tenantId: string;
    homeId?: string;
    generationId: string;
  }): Promise<KnowledgeDocumentRecord[]> {
    return [...this.documents.values()]
      .filter((document) => document.tenantId === input.tenantId)
      .filter((document) => document.generationId === input.generationId)
      .filter((document) =>
        input.homeId ? document.homeId === input.homeId : true,
      )
      .map((document) => this.#clone(document));
  }

  #clone(document: KnowledgeDocumentRecord): KnowledgeDocumentRecord {
    return {
      ...document,
      labelKeys: [...document.labelKeys],
      source: { ...document.source },
    };
  }
}
