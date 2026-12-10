import assert from "node:assert/strict";
import test from "node:test";
import {
  indexKnowledgeDocument,
  InMemoryKnowledgeGenerationRepository,
  searchDocumentsByLabels,
} from "@alterock/domain";
import { newDb } from "pg-mem";
import { applyKnowledgeDocumentMigrations } from "./migrate-knowledge-document-schema.js";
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
