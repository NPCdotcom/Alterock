import assert from "node:assert/strict";
import test from "node:test";
import { newDb } from "pg-mem";
import { createTaxonomyRepository } from "./create-taxonomy-repository.js";
import { INTAKE_SCHEMA_SQL } from "./intake-schema.js";
import { PostgresIntakeRepository } from "./postgres-intake-repository.js";

const T = "2026-12-25T00:00:00.000Z";
const home = { tenantId: "debug", homeId: "sikuttar" };

function makePool() {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  const { Pool } = db.adapters.createPg();
  return { db, pool: new Pool() };
}

test("one open proposal per home, and a stale write is refused", async () => {
  const { proposals } = await createTaxonomyRepository({ pool: makePool().pool });
  const input = { home, createdBy: "user:a", now: T };
  const { proposal } = await proposals.createProposal(input);
  const again = await proposals.createProposal(input);
  assert.equal(again.outcome, "existing");
  assert.equal(again.proposal.proposalId, proposal.proposalId);
  assert.equal((await proposals.findWaitingProposal(T))?.proposalId, proposal.proposalId);

  const write = (fromVersion: number, state: "running" | "dismissed") =>
    proposals.updateProposal({
      proposalId: proposal.proposalId,
      fromVersion,
      update: { state, leaseUntil: "2026-12-25T00:05:00.000Z", inquiryCount: 3 },
      now: T,
    });
  assert.equal((await write(1, "running"))?.inquiryCount, 3);
  assert.equal(await write(1, "running"), null);
  assert.equal(await proposals.findWaitingProposal(T), null);
  assert.ok(await proposals.findWaitingProposal("2026-12-25T00:06:00.000Z"));

  assert.equal((await write(2, "dismissed"))?.state, "dismissed");
  const next = await proposals.createProposal({ ...input, now: "2026-12-25T01:00:00.000Z" });
  assert.equal(next.outcome, "created");
  const latest = await proposals.getLatestProposal(home);
  assert.equal(latest?.proposalId, next.proposal.proposalId);
});

test("imported inquiries are stored once, without jobs, and queued for labels once", async () => {
  const { db, pool } = makePool();
  db.public.none(INTAKE_SCHEMA_SQL);
  const repository = new PostgresIntakeRepository(pool);
  const item = (issueKey: string, title: string) => ({
    tenantId: "debug",
    spaceKey: "import",
    projectKey: "sikuttar",
    issueKey,
    productIds: ["sikuttar"],
    githubTarget: { provider: "github" as const, repository: "o/r" },
    title,
    body: "b",
  });
  const load = (inquiries: Array<ReturnType<typeof item>>) =>
    repository.importInquiries({ inquiries, actor: "user:a", now: T });
  assert.equal(await load([]), 0);
  assert.equal(await load([item("SKQ-001", "t")]), 1);
  // Known ids and repeats inside one file are skipped; the new one is still stored.
  assert.equal(
    await load([item("SKQ-001", "x"), item("SKQ-002", "u"), item("SKQ-002", "y")]),
    1,
  );
  const stored = await repository.listInquiries({ tenantId: "debug" });
  assert.deepEqual(stored.map((row) => [row.issueKey, row.title, row.createdBy]).sort(), [
    ["SKQ-001", "t", "user:a"],
    ["SKQ-002", "u", "user:a"],
  ]);
  const inquiry = stored.find((row) => row.issueKey === "SKQ-001");
  assert.ok(inquiry);
  assert.deepEqual(inquiry.productIds, ["sikuttar"]);
  assert.equal(inquiry.classificationStatus, "pending");

  const queue = { inquiryIds: [inquiry.inquiryId], correlationId: "c", now: T };
  assert.equal(await repository.queueClassification(queue), 1);
  assert.equal(await repository.queueClassification(queue), 0);
  const count = async (table: string) =>
    Number((await pool.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n);
  assert.equal(await count("outbox_events"), 1);
  assert.equal(await count("intake_jobs"), 0);
});
