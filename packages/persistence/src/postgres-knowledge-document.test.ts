import assert from "node:assert/strict";
import test from "node:test";
import {
  deleteRegisteredDocument,
  indexKnowledgeDocument,
  InMemoryKnowledgeGenerationRepository,
  searchDocumentsByLabels,
} from "@alterock/domain";
import { newDb } from "pg-mem";
import { applyAuditMigrations } from "./migrate-audit-schema.js";
import { applyKnowledgeDocumentMigrations } from "./migrate-knowledge-document-schema.js";
import { PostgresAuditRepository } from "./postgres-audit-repository.js";
import { PostgresKnowledgeDocumentRepository } from "./postgres-knowledge-document-repository.js";

async function createRepo() {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  await applyKnowledgeDocumentMigrations(pool, "2026-12-10T00:00:00.000Z");
  return new PostgresKnowledgeDocumentRepository(pool);
}

test("Postgres knowledge documents index and search by labels", async () => {
  const repository = await createRepo();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const indexed = await indexKnowledgeDocument({
    tenantId: "alterbooth",
    homeId: "_company",
    title: "Auth FAQ",
    body: "password reset",
    labelKeys: ["area.auth"],
    source: { type: "wiki", externalId: "faq-auth" },
    repository,
    generationRepository: generations,
  });
  assert.equal(indexed.kind, "created");
  if (indexed.kind !== "created") {
    return;
  }
  assert.ok(indexed.document.generationId);

  const result = await searchDocumentsByLabels({
    tenantId: "alterbooth",
    homeId: "_company",
    labelKeys: ["area.auth"],
    repository,
    generationRepository: generations,
  });
  assert.ok(!("kind" in result));
  if ("kind" in result) {
    return;
  }
  assert.equal(result.hits.length, 1);
  assert.equal(result.hits[0]?.citation.title, "Auth FAQ");
  assert.equal(result.hits[0]?.shareBasis.scope, "company");
  assert.equal(result.criteria.generationId, indexed.document.generationId);
});

test("Postgres deletes a registered document and keeps its text in the audit record", async () => {
  const { Pool } = newDb({ autoCreateForeignKeyIndices: true }).adapters.createPg();
  const pool = new Pool();
  await applyKnowledgeDocumentMigrations(pool, "2026-12-10T00:00:00.000Z");
  await applyAuditMigrations(pool, "2026-12-10T00:00:00.000Z");
  const documents = new PostgresKnowledgeDocumentRepository(pool);
  const audits = new PostgresAuditRepository(pool);
  const generations = new InMemoryKnowledgeGenerationRepository();
  const indexed = await indexKnowledgeDocument({
    tenantId: "debug",
    homeId: "sikuttar",
    title: "Old note",
    body: "text",
    labelKeys: ["topic.general"],
    source: { type: "manual", externalId: "old" },
    repository: documents,
    generationRepository: generations,
  });
  assert.ok(indexed.kind !== "rejected");
  const { documentId } = indexed.document;
  const shown = await documents.getById(documentId);

  const result = await deleteRegisteredDocument({
    documentId,
    expectedUpdatedAt: shown!.updatedAt,
    actor: "approver-1",
    documents,
    generations,
    audits,
  });

  assert.equal(result.kind, "deleted");
  assert.equal(await documents.getById(documentId), null);
  const [record] = await audits.listByInquiry({ inquiryId: documentId });
  assert.equal(record?.action, "knowledge_document.deleted");
  assert.equal(record?.detail?.body, "text");
});
