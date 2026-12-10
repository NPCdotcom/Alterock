import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  InMemoryJobQueueTransport,
  publishPendingIntakeJobs,
  type IntakeRuntimeConfig,
} from "@alterock/domain";
import { newDb } from "pg-mem";
import { INTAKE_SCHEMA_SQL } from "./intake-schema.js";
import { PostgresIntakeRepository } from "./postgres-intake-repository.js";

async function createPgMemWorker() {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  db.public.none(INTAKE_SCHEMA_SQL);
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  return {
    repository: new PostgresIntakeRepository(pool),
    pool,
  };
}

const config: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [{ spaceKey: "ALTER", projectKey: "SUPPORT", productIds: [] }],
};

async function seedQueuedJob(
  repository: PostgresIntakeRepository,
): Promise<{ jobId: string; version: number }> {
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
      githubTarget: config.companyGithubDefault,
    },
    sourceEventKey: `fp:transport:${randomUUID()}`,
    correlationId: "corr-transport",
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(created.outcome, "created");
  if (created.outcome !== "created") {
    throw new Error("expected created");
  }
  return { jobId: created.job.jobId, version: created.job.version };
}

test("AC1 schema has transport_state and next_attempt_at", async () => {
  const { pool } = await createPgMemWorker();
  const columns = await pool.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_name = 'intake_jobs'
       AND column_name IN ('transport_state', 'next_attempt_at')
     ORDER BY column_name`,
  );
  const names = columns.rows.map((row: { column_name: string }) => row.column_name);
  assert.deepEqual(names, ["next_attempt_at", "transport_state"]);
});

test("AC2 pending queued job lists then mark delivers and drops from list", async () => {
  const { repository } = await createPgMemWorker();
  const { jobId, version } = await seedQueuedJob(repository);

  const listed = await repository.listJobsForTransport({
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(listed.length, 1);
  assert.equal(listed[0]?.jobId, jobId);
  assert.equal(listed[0]?.transportState, "pending");
  assert.equal(listed[0]?.state, "queued");

  const delivered = await repository.markJobTransportDelivered({
    jobId,
    version,
    now: "2026-12-09T12:00:01.000Z",
  });
  assert.equal(delivered?.transportState, "delivered");
  assert.equal(delivered?.version, version + 1);

  const after = await repository.listJobsForTransport({
    now: "2026-12-09T12:00:02.000Z",
  });
  assert.equal(after.length, 0);
});

test("AC3 mark is version-safe and idempotent for already delivered", async () => {
  const { repository } = await createPgMemWorker();
  const { jobId, version } = await seedQueuedJob(repository);

  const stale = await repository.markJobTransportDelivered({
    jobId,
    version: version + 10,
    now: "2026-12-09T12:00:01.000Z",
  });
  assert.equal(stale, null);

  const first = await repository.markJobTransportDelivered({
    jobId,
    version,
    now: "2026-12-09T12:00:02.000Z",
  });
  assert.equal(first?.transportState, "delivered");

  const again = await repository.markJobTransportDelivered({
    jobId,
    version: first!.version,
    now: "2026-12-09T12:00:03.000Z",
  });
  assert.equal(again?.transportState, "delivered");
  assert.equal(again?.version, first!.version);
});

test("AC4 fail→retry_wait resets transport pending and publish works", async () => {
  const { repository } = await createPgMemWorker();
  const transport = new InMemoryJobQueueTransport();
  const { jobId } = await seedQueuedJob(repository);

  const firstPublish = await publishPendingIntakeJobs({
    repository,
    transport,
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(firstPublish.published, 1);
  assert.equal((await repository.getJob(jobId))?.transportState, "delivered");

  const claimed = await repository.claimJob({
    jobId,
    workerId: "w-transport",
    now: "2026-12-09T12:00:01.000Z",
    leaseMs: 30_000,
  });
  assert.equal(claimed.outcome, "claimed");
  if (claimed.outcome !== "claimed") {
    throw new Error("expected claimed");
  }

  const failed = await repository.failFetchJob({
    jobId,
    version: claimed.job.version,
    now: "2026-12-09T12:00:02.000Z",
    correlationId: "corr-retry",
    category: "transient_dependency",
    nextState: "retry_wait",
    nextAttemptAt: "2026-12-09T12:00:32.000Z",
  });
  assert.equal(failed?.state, "retry_wait");
  assert.equal(failed?.transportState, "pending");
  assert.equal(failed?.nextAttemptAt, "2026-12-09T12:00:32.000Z");

  const listed = await repository.listJobsForTransport({
    now: "2026-12-09T12:00:02.000Z",
  });
  assert.equal(listed.length, 1);
  assert.equal(listed[0]?.jobId, jobId);

  const secondPublish = await publishPendingIntakeJobs({
    repository,
    transport,
    now: "2026-12-09T12:00:02.000Z",
  });
  assert.equal(secondPublish.published, 1);
  assert.equal(transport.messages.length, 2);
  assert.equal(transport.messages[1]?.visibilityTimeoutSeconds, 30);
  assert.equal((await repository.getJob(jobId))?.transportState, "delivered");
});

test("AC5 claim before nextAttemptAt is lost; after is claimed", async () => {
  const { repository } = await createPgMemWorker();
  const { jobId } = await seedQueuedJob(repository);

  const claimed = await repository.claimJob({
    jobId,
    workerId: "w1",
    now: "2026-12-09T12:00:00.000Z",
    leaseMs: 30_000,
  });
  assert.equal(claimed.outcome, "claimed");
  if (claimed.outcome !== "claimed") {
    throw new Error("expected claimed");
  }

  await repository.failFetchJob({
    jobId,
    version: claimed.job.version,
    now: "2026-12-09T12:00:01.000Z",
    correlationId: "corr-gate",
    category: "transient_dependency",
    nextState: "retry_wait",
    nextAttemptAt: "2026-12-09T12:00:10.000Z",
  });

  const early = await repository.claimJob({
    jobId,
    workerId: "w2",
    now: "2026-12-09T12:00:05.000Z",
    leaseMs: 30_000,
  });
  assert.equal(early.outcome, "lost");
  assert.equal(early.job?.state, "retry_wait");

  const ready = await repository.claimJob({
    jobId,
    workerId: "w2",
    now: "2026-12-09T12:00:10.000Z",
    leaseMs: 30_000,
  });
  assert.equal(ready.outcome, "claimed");
  if (ready.outcome !== "claimed") {
    throw new Error("expected claimed");
  }
  assert.equal(ready.job.state, "claimed");
  assert.equal(ready.job.nextAttemptAt, undefined);
});
