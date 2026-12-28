import { createHash } from "node:crypto";
import { appendAuditRecord } from "../audit/append-audit-record.js";
import type { AuditRepository } from "../audit/types.js";
import type {
  KnowledgeGenerationRepository,
  KnowledgeHomeKey,
} from "../knowledge/types.js";
import { knowledgeDocumentNaturalKey } from "./index-knowledge-document.js";
import type {
  KnowledgeDocumentRecord,
  KnowledgeDocumentRepository,
} from "./types.js";

/**
 * Documents the search uses now, except published label documents: those are
 * withdrawn as a whole, which also restores their previous version.
 */
export async function listRegisteredDocuments(input: {
  home: KnowledgeHomeKey;
  documents: KnowledgeDocumentRepository;
  generations: KnowledgeGenerationRepository;
}): Promise<KnowledgeDocumentRecord[]> {
  const generation = await input.generations.getActiveGeneration(
    input.home,
    "label_index",
  );
  if (!generation) return [];
  const documents = await input.documents.listVisibleDocuments({
    ...input.home,
    generationId: generation.generationId,
  });
  return documents.filter(({ source }) => source.type !== "generated");
}

/** Tells which file was deleted, and nothing of what it said. */
export function productCopyRecord(copy: {
  source: { type: string; url?: string; externalId?: string };
  body: string;
}) {
  const { type, url, externalId } = copy.source;
  return {
    source: { type, url: url ?? externalId },
    bodySha256: createHash("sha256").update(copy.body).digest("hex"),
  };
}

export type DeleteRegisteredDocumentResult =
  | { kind: "deleted"; document: KnowledgeDocumentRecord }
  | { kind: "not_found" }
  | { kind: "rejected"; reason: string }
  | { kind: "conflict"; reason: string };

export async function deleteRegisteredDocument(input: {
  documentId: string;
  /** The version the person looked at before deciding. */
  expectedUpdatedAt: string;
  actor: string;
  documents: KnowledgeDocumentRepository;
  generations: KnowledgeGenerationRepository;
  audits: AuditRepository;
  now?: string;
}): Promise<DeleteRegisteredDocumentResult> {
  const document = await input.documents.getById(input.documentId);
  if (!document) return { kind: "not_found" };
  if (document.source.type === "generated") {
    return { kind: "rejected", reason: "withdraw the label document instead" };
  }
  if (document.updatedAt !== input.expectedUpdatedAt) {
    return { kind: "conflict", reason: "the document changed after it was shown" };
  }

  const { tenantId, homeId, source } = document;
  // Written first, so no document disappears without a record. The detail holds
  // everything needed to register the document again, except for a copy of a
  // product file: deleting that has to remove the text everywhere.
  const recorded = await appendAuditRecord({
    repository: input.audits,
    tenantId,
    // Audit rows need an inquiry id. A document has none, so its own id stands in.
    inquiryId: document.documentId,
    correlationId: document.documentId,
    category: "decision",
    action: "knowledge_document.deleted",
    actor: input.actor,
    objectType: "KnowledgeDocument",
    objectId: document.documentId,
    productIds: homeId === "_company" ? [] : [homeId],
    detail:
      source.type === "github"
        ? { homeId, ...productCopyRecord({ source, body: document.body }) }
        : {
            homeId,
            title: document.title,
            body: document.body,
            labelKeys: document.labelKeys,
            shareScope: document.shareScope,
            sensitivity: document.sensitivity,
            source,
          },
    now: input.now,
  });
  if (recorded.kind === "rejected") return recorded;

  // Copies in other indexes go too, or switching to one would bring it back.
  // The one on screen goes last, so a failed attempt can be repeated.
  const { externalId } = source;
  if (externalId) {
    const all = await input.generations.listGenerations(
      { tenantId, homeId },
      "label_index",
    );
    for (const { generationId } of all) {
      if (generationId === document.generationId) continue;
      await input.documents.deleteByNaturalKey(
        knowledgeDocumentNaturalKey({
          tenantId,
          homeId,
          generationId,
          sourceType: source.type,
          externalId,
        }),
      );
    }
  }
  await input.documents.deleteByNaturalKey(document.naturalKey);
  return { kind: "deleted", document };
}
