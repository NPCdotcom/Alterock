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
