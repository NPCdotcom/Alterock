import { randomUUID } from "node:crypto";
import type { KnowledgeDocumentRepository } from "../retrieval/types.js";
import { taxonomyNaturalKey, type TaxonomyHomeKey } from "../taxonomy/types.js";
import {
  isOpenLabelDocument,
  type LabelDocumentRecord,
  type LabelDocumentRepository,
  type LabelDocumentUpdate,
  type ReceivedMaterial,
  type ReferenceAnswer,
} from "./store-types.js";

export class InMemoryLabelDocumentRepository implements LabelDocumentRepository {
  readonly records = new Map<string, LabelDocumentRecord>();
  readonly answers = new Map<string, Map<string, string>>();
  readonly received = new Map<string, ReceivedMaterial>();

  /** Search results come from this repository, so publishing writes there too. */
  constructor(private readonly documents: KnowledgeDocumentRepository) {}

  #ofHome(home: TaxonomyHomeKey): LabelDocumentRecord[] {
    return [...this.records.values()].filter(
      (item) => taxonomyNaturalKey(item.home) === taxonomyNaturalKey(home),
    );
  }

  #write(documentId: string, update: LabelDocumentUpdate, now: string): LabelDocumentRecord {
    const current = this.records.get(documentId)!;
    const next = {
      ...current,
      ...structuredClone(update),
      version: current.version + 1,
      updatedAt: now,
    };
    this.records.set(documentId, next);
    return structuredClone(next);
  }

  async createDocument(input: Parameters<LabelDocumentRepository["createDocument"]>[0]) {
    const open = this.#ofHome(input.home).find(
      (item) => item.labelKey === input.labelKey && isOpenLabelDocument(item.state),
    );
    if (open) {
      return { outcome: "existing" as const, document: structuredClone(open) };
    }
    const { now, ...rest } = input;
    const document: LabelDocumentRecord = {
      ...structuredClone(rest),
      documentId: randomUUID(),
      state: "queued",
      version: 1,
      attempts: 0,
      questions: [],
      materials: [],
      notes: [],
      published: [],
      events: [{ action: "requested", actor: input.createdBy, at: now }],
      createdAt: now,
      updatedAt: now,
    };
    this.records.set(document.documentId, document);
    return { outcome: "created" as const, document: structuredClone(document) };
  }

  async getDocument(documentId: string) {
    return structuredClone(this.records.get(documentId) ?? null);
  }

  async listDocuments(home: TaxonomyHomeKey) {
    // Insertion order is creation order.
    return structuredClone(this.#ofHome(home).reverse());
  }

  async findWaitingDocument(now: string) {
    const waiting = [...this.records.values()].find(
      (item) =>
        item.state === "queued" ||
        (item.state === "running" && (item.leaseUntil ?? "") <= now),
    );
    return structuredClone(waiting ?? null);
  }

  async findDocumentToCheck(before: string) {
    const due = [...this.records.values()].find(
      (item) => item.state === "published" && (item.sourceCheck?.at ?? "") < before,
    );
    return structuredClone(due ?? null);
  }

  async updateDocument(input: Parameters<LabelDocumentRepository["updateDocument"]>[0]) {
    return this.records.get(input.documentId)?.version === input.fromVersion
      ? this.#write(input.documentId, input.update, input.now)
      : null;
  }

  async switchPublished(input: Parameters<LabelDocumentRepository["switchPublished"]>[0]) {
    const steps = [input.retire, input.publish].filter((step) => step !== undefined);
    if (
      steps.some((step) => this.records.get(step.documentId)?.version !== step.fromVersion)
    ) {
      return false;
    }
    const target = input.publish && this.records.get(input.publish.documentId)!;
    const inTheWay =
      target &&
      this.#ofHome(target.home).some(
        (item) =>
          item.labelKey === target.labelKey &&
          item.state === "published" &&
          item.documentId !== input.retire?.documentId,
      );
    if (inTheWay) {
      return false;
    }
    for (const step of steps) {
      this.#write(step.documentId, step.update, input.now);
    }
    for (const key of input.removeNaturalKeys) {
      await this.documents.deleteByNaturalKey(key);
    }
    for (const document of input.add) {
      await this.documents.upsertDocument({ ...document, now: input.now });
    }
    return true;
  }

  async saveReceivedMaterial(input: Omit<ReceivedMaterial, "materialId">) {
    const material = { ...structuredClone(input), materialId: randomUUID() };
    this.received.set(material.materialId, material);
    return structuredClone(material);
  }

  async listReceivedMaterials(home: TaxonomyHomeKey) {
    return structuredClone(
      [...this.received.values()]
        .filter((item) => taxonomyNaturalKey(item.home) === taxonomyNaturalKey(home))
        .reverse(),
    );
  }

  async deleteReceivedMaterial(materialId: string) {
    this.received.delete(materialId);
  }

  async saveReferenceAnswers(
    input: Parameters<LabelDocumentRepository["saveReferenceAnswers"]>[0],
  ) {
    const key = taxonomyNaturalKey(input.home);
    const answers = this.answers.get(key) ?? new Map<string, string>();
    for (const { inquiryId, answer } of input.answers) answers.set(inquiryId, answer);
    this.answers.set(key, answers);
  }

  async listReferenceAnswers(home: TaxonomyHomeKey): Promise<ReferenceAnswer[]> {
    return [...(this.answers.get(taxonomyNaturalKey(home)) ?? [])].map(
      ([inquiryId, answer]) => ({ inquiryId, answer }),
    );
  }
}
