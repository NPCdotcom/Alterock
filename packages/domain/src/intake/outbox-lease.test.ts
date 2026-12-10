import assert from "node:assert/strict";
import test from "node:test";
import {
  InMemoryJobQueueTransport,
  publishPendingIntakeJobs,
} from "./job-queue-publisher.js";
import { InMemoryIntakeRepository } from "./in-memory-repository.js";
import type { IntakeRuntimeConfig } from "./types.js";

const config: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [{ spaceKey: "ALTER", projectKey: "SUPPORT", productIds: [] }],
};

async function seedJob(repository: InMemoryIntakeRepository, key: string) {
  const created = await repository.acceptAtomic({
    event: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: `SUPPORT-${key}`,
      eventType: "issue.created",
    },
    routing: {
      productIds: [],
      githubTarget: config.companyGithubDefault,
    },
    sourceEventKey: `fp:lease:${key}`,
    correlationId: `c-${key}`,
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(created.outcome, "created");
  if (created.outcome !== "created") {
    throw new Error("expected created");
  }
  return created.job;
}

test("AC1 concurrent claimJobsForTransport elects a single winner per job", async () => {
  const repository = new InMemoryIntakeRepository();
  const job = await seedJob(repository, "c1");

  const results = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      repository.claimJobsForTransport({
        relayId: `relay-${i}`,
        now: "2026-12-09T12:00:00.000Z",
        leaseMs: 30_000,
        limit: 1,
      }),
    ),
  );

  const winners = results.filter((batch) => batch.length === 1);
  assert.equal(winners.length, 1);
  assert.equal(winners[0]?.[0]?.jobId, job.jobId);
  assert.equal(
    results.reduce((sum, batch) => sum + batch.length, 0),
    1,
  );
});

test("AC2 active transport lease blocks other relays", async () => {
  const repository = new InMemoryIntakeRepository();
  await seedJob(repository, "c2");

  const first = await repository.claimJobsForTransport({
    relayId: "relay-a",
    now: "2026-12-09T12:00:00.000Z",
    leaseMs: 30_000,
  });
  assert.equal(first.length, 1);

  const second = await repository.claimJobsForTransport({
    relayId: "relay-b",
    now: "2026-12-09T12:00:10.000Z",
    leaseMs: 30_000,
  });
  assert.equal(second.length, 0);
});

test("AC3 expired transport lease can be reclaimed", async () => {
  const repository = new InMemoryIntakeRepository();
  const job = await seedJob(repository, "c3");

  const first = await repository.claimJobsForTransport({
    relayId: "relay-a",
    now: "2026-12-09T12:00:00.000Z",
    leaseMs: 5_000,
  });
  assert.equal(first.length, 1);

  const second = await repository.claimJobsForTransport({
    relayId: "relay-b",
    now: "2026-12-09T12:00:06.000Z",
    leaseMs: 30_000,
  });
  assert.equal(second.length, 1);
  assert.equal(second[0]?.jobId, job.jobId);
  assert.equal(second[0]?.transportLeaseOwner, "relay-b");
});

test("AC4 publish claims then send; failure releases for retry", async () => {
  const repository = new InMemoryIntakeRepository();
  await seedJob(repository, "c4");
  const transport = new InMemoryJobQueueTransport();
  transport.failNextSend = true;

  const failed = await publishPendingIntakeJobs({
    repository,
    transport,
    now: "2026-12-09T12:00:00.000Z",
    relayId: "relay-fail",
  });
  assert.equal(failed.failed, 1);
  assert.equal(transport.messages.length, 0);

  const job = [...repository.jobs.values()][0];
  assert.equal(job?.transportLeaseOwner, undefined);
  assert.equal(job?.transportState, "pending");

  const ok = await publishPendingIntakeJobs({
    repository,
    transport,
    now: "2026-12-09T12:00:01.000Z",
    relayId: "relay-ok",
  });
  assert.equal(ok.published, 1);
  assert.equal(transport.messages.length, 1);
});

test("AC5 mark delivered clears lease and prevents re-claim", async () => {
  const repository = new InMemoryIntakeRepository();
  await seedJob(repository, "c5");

  const published = await publishPendingIntakeJobs({
    repository,
    transport: new InMemoryJobQueueTransport(),
    now: "2026-12-09T12:00:00.000Z",
    relayId: "relay-done",
  });
  assert.equal(published.published, 1);

  const job = [...repository.jobs.values()][0];
  assert.equal(job?.transportState, "delivered");
  assert.equal(job?.transportLeaseOwner, undefined);
  assert.equal(job?.transportLeaseUntil, undefined);

  const again = await repository.claimJobsForTransport({
    relayId: "relay-other",
    now: "2026-12-09T12:00:01.000Z",
    leaseMs: 30_000,
  });
  assert.equal(again.length, 0);
});
