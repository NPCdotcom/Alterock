import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { newDb } from "pg-mem";
import { INTAKE_SCHEMA_SQL } from "./intake-schema.js";
import { PostgresIntakeRepository } from "./postgres-intake-repository.js";

async function createPgMemWorker() {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  db.public.none(INTAKE_SCHEMA_SQL);
  const { Pool } = db.adapters.createPg();
  return new PostgresIntakeRepository(new Pool());
}

async function seedQueuedJob(repository: PostgresIntakeRepository) {
  const created = await repository.acceptAtomic({
    event: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: `SUPPORT-${randomUUID().slice(0, 8)}`,
      eventType: "issue.created",
    },
    routing: {
      productIds: [],
      githubTarget: {
        provider: "github",
        repository: "NPCdotcom/Alterock",
      },
    },
    sourceEventKey: `fp:tlease:${randomUUID()}`,
    correlationId: "corr-tlease",
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(created.outcome, "created");
  if (created.outcome !== "created") {
    throw new Error("expected created");
  }
  return created.job;
}

test("Postgres claimJobsForTransport is exclusive under concurrency", async () => {
  const repository = await createPgMemWorker();
  const job = await seedQueuedJob(repository);

  const results = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      repository.claimJobsForTransport({
        relayId: `pg-relay-${i}`,
        now: "2026-12-09T12:00:00.000Z",
        leaseMs: 30_000,
        limit: 1,
      }),
    ),
  );

  const winners = results.filter((batch) => batch.length === 1);
  assert.equal(winners.length, 1);
  assert.equal(winners[0]?.[0]?.jobId, job.jobId);
});
