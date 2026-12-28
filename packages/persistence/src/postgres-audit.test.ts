import assert from "node:assert/strict";
import test from "node:test";
import { appendAuditRecord, listAuditRecords } from "@alterock/domain";
import { newDb } from "pg-mem";
import { applyAuditMigrations } from "./migrate-audit-schema.js";
import { PostgresAuditRepository } from "./postgres-audit-repository.js";

async function createRepo() {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  await applyAuditMigrations(pool, "2026-12-10T00:00:00.000Z");
  return new PostgresAuditRepository(pool);
}

test("Postgres audit append and list by inquiry with product filter", async () => {
  const repository = await createRepo();
  const first = await appendAuditRecord({
    tenantId: "alterbooth",
    inquiryId: "11111111-1111-4111-8111-111111111111",
    correlationId: "c1",
    category: "decision",
    action: "labels.confirmed",
    actor: "user:alice",
    objectType: "Inquiry",
    objectId: "11111111-1111-4111-8111-111111111111",
    productIds: ["prod-a"],
    repository,
    now: "2026-12-10T08:00:00.000Z",
  });
  assert.equal(first.kind, "appended");

  await appendAuditRecord({
    tenantId: "alterbooth",
    inquiryId: "11111111-1111-4111-8111-111111111111",
    correlationId: "c2",
    category: "decision",
    action: "draft.approved",
    actor: "user:bob",
    objectType: "AnswerDraft",
    objectId: "draft-1",
    productIds: ["prod-b"],
    repository,
    now: "2026-12-10T08:01:00.000Z",
  });

  const listed = await listAuditRecords({
    inquiryId: "11111111-1111-4111-8111-111111111111",
    repository,
  });
  assert.equal(listed.kind, "listed");
  if (listed.kind !== "listed") {
    return;
  }
  assert.equal(listed.records.length, 2);
  assert.deepEqual(
    listed.records.map((r) => r.action),
    ["labels.confirmed", "draft.approved"],
  );

  const filtered = await listAuditRecords({
    inquiryId: "11111111-1111-4111-8111-111111111111",
    productId: "prod-a",
    repository,
  });
  assert.equal(filtered.kind, "listed");
  if (filtered.kind !== "listed") {
    return;
  }
  assert.equal(filtered.records.length, 1);
  assert.equal(filtered.records[0]?.action, "labels.confirmed");
});

test("old records of deleted product files lose the text, other records keep it", async () => {
  const { Pool } = newDb({ autoCreateForeignKeyIndices: true }).adapters.createPg();
  const pool = new Pool();
  const repository = new PostgresAuditRepository(pool);
  await applyAuditMigrations(pool);
  // As if the new step had not run yet.
  await pool.query(`DELETE FROM schema_migrations WHERE id LIKE '%remove-product-text%'`);
  const add = async (inquiryId: string, type: string) => {
    await appendAuditRecord({
      tenantId: "t",
      inquiryId,
      correlationId: inquiryId,
      category: "decision",
      action: "knowledge_document.deleted",
      actor: "user:a",
      objectType: "KnowledgeDocument",
      objectId: inquiryId,
      detail: { homeId: "p", title: "README.md", body: "secret text", source: { type, url: "https://x.test/a" } },
      repository,
    });
  };
  const copy = "22222222-2222-4222-8222-222222222222";
  const note = "33333333-3333-4333-8333-333333333333";
  await add(copy, "github");
  await add(note, "manual");
  const run = await applyAuditMigrations(pool);
  assert.equal(run.applied.length, 1);
  assert.deepEqual((await applyAuditMigrations(pool)).applied, []);

  const [cleaned] = await repository.listByInquiry({ inquiryId: copy });
  assert.ok(!JSON.stringify(cleaned).includes("secret text"));
  assert.deepEqual(cleaned?.detail?.source, { type: "github", url: "https://x.test/a" });
  assert.match(String(cleaned?.detail?.bodySha256), /^[0-9a-f]{64}$/);
  assert.equal(cleaned?.actor, "user:a");
  const [kept] = await repository.listByInquiry({ inquiryId: note });
  assert.equal(kept?.detail?.body, "secret text");
});
