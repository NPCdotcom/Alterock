import assert from "node:assert/strict";
import test from "node:test";
import { acceptSourceEvent } from "./accept-source-event.js";
import {
  computeVisibilityTimeoutSeconds,
  InMemoryJobQueueTransport,
  MAX_VISIBILITY_TIMEOUT_SECONDS,
  publishPendingIntakeJobs,
} from "./job-queue-publisher.js";
import { InMemoryIntakeRepository } from "./in-memory-repository.js";
import { classifyFetchFailure } from "./classify-failure.js";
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

test("AC1 visibility matches nextAttemptAt delay and caps at 7d", () => {
  assert.equal(
    computeVisibilityTimeoutSeconds({
      now: "2026-12-09T12:00:00.000Z",
      nextAttemptAt: "2026-12-09T12:00:05.000Z",
    }),
    5,
  );
  assert.equal(
    computeVisibilityTimeoutSeconds({
      now: "2026-12-09T12:00:00.000Z",
      nextAttemptAt: "2026-12-09T11:59:00.000Z",
    }),
    0,
  );
  assert.equal(
    computeVisibilityTimeoutSeconds({
      now: "2026-12-09T12:00:00.000Z",
    }),
    0,
  );
  const capped = computeVisibilityTimeoutSeconds({
    now: "2026-12-09T12:00:00.000Z",
    nextAttemptAt: "2027-12-09T12:00:00.000Z",
  });
  assert.equal(capped, MAX_VISIBILITY_TIMEOUT_SECONDS);
});

test("AC2 queued pending job publishes with visibility 0 and becomes delivered", async () => {
  const repository = new InMemoryIntakeRepository();
  const transport = new InMemoryJobQueueTransport();
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-1",
      eventType: "issue.created",
      notificationId: "n-qp-1",
      title: "t",
      body: "b",
    },
    providedSecret: "secret-1",
    config,
    repository,
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(accepted.kind, "accepted");

  const result = await publishPendingIntakeJobs({
    repository,
    transport,
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(result.published, 1);
  assert.equal(transport.messages.length, 1);
  assert.equal(transport.messages[0]?.visibilityTimeoutSeconds, 0);
  assert.equal(transport.messages[0]?.queueName, "alterock-fetch-canonical-issue");

  const job = [...repository.jobs.values()][0];
  assert.equal(job?.transportState, "delivered");
});

test("AC3 retry_wait with future nextAttemptAt publishes delayed visibility", async () => {
  const repository = new InMemoryIntakeRepository();
  const transport = new InMemoryJobQueueTransport();
  const created = await repository.acceptAtomic({
    event: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-2",
      eventType: "issue.created",
    },
    routing: {
      productIds: [],
      githubTarget: config.companyGithubDefault,
    },
    sourceEventKey: "k-retry",
    correlationId: "c1",
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(created.outcome, "created");
  if (created.outcome !== "created") {
    throw new Error("expected created");
  }

  const claimed = await repository.claimJob({
    jobId: created.job.jobId,
    workerId: "w1",
    now: "2026-12-09T12:00:00.000Z",
    leaseMs: 30_000,
  });
  assert.equal(claimed.outcome, "claimed");
  if (claimed.outcome !== "claimed") {
    throw new Error("expected claimed");
  }

  const classified = classifyFetchFailure({
    category: "transient_dependency",
    attempts: claimed.job.attempts,
    now: "2026-12-09T12:00:00.000Z",
    jitterRatio: 0,
  });
  await repository.failFetchJob({
    jobId: claimed.job.jobId,
    version: claimed.job.version,
    now: "2026-12-09T12:00:00.000Z",
    correlationId: "c1",
    category: "transient_dependency",
    nextState: classified.nextState,
    nextAttemptAt: classified.nextAttemptAt,
  });

  const result = await publishPendingIntakeJobs({
    repository,
    transport,
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(result.published, 1);
  assert.equal(transport.messages[0]?.visibilityTimeoutSeconds, 1);
});

test("AC4 already delivered jobs are not resent", async () => {
  const repository = new InMemoryIntakeRepository();
  const transport = new InMemoryJobQueueTransport();
  await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-3",
      eventType: "issue.created",
      notificationId: "n-qp-3",
      title: "t",
      body: "b",
    },
    providedSecret: "secret-1",
    config,
    repository,
  });

  const first = await publishPendingIntakeJobs({ repository, transport });
  const second = await publishPendingIntakeJobs({ repository, transport });
  assert.equal(first.published, 1);
  assert.equal(second.published, 0);
  assert.equal(second.attempted, 0);
  assert.equal(transport.messages.length, 1);
});

test("AC5 fail→retry_wait resets transport to pending for republish", async () => {
  const repository = new InMemoryIntakeRepository();
  const transport = new InMemoryJobQueueTransport();
  const created = await repository.acceptAtomic({
    event: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-4",
      eventType: "issue.created",
    },
    routing: {
      productIds: [],
      githubTarget: config.companyGithubDefault,
    },
    sourceEventKey: "k-repub",
    correlationId: "c2",
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(created.outcome, "created");
  if (created.outcome !== "created") {
    throw new Error("expected created");
  }

  await publishPendingIntakeJobs({ repository, transport });
  assert.equal([...repository.jobs.values()][0]?.transportState, "delivered");

  const claimed = await repository.claimJob({
    jobId: created.job.jobId,
    workerId: "w1",
    now: "2026-12-09T12:00:00.000Z",
    leaseMs: 30_000,
  });
  assert.equal(claimed.outcome, "claimed");
  if (claimed.outcome !== "claimed") {
    throw new Error("expected claimed");
  }

  await repository.failFetchJob({
    jobId: claimed.job.jobId,
    version: claimed.job.version,
    now: "2026-12-09T12:00:00.000Z",
    correlationId: "c2",
    category: "transient_dependency",
    nextState: "retry_wait",
    nextAttemptAt: "2026-12-09T12:00:30.000Z",
  });
  assert.equal([...repository.jobs.values()][0]?.transportState, "pending");

  const again = await publishPendingIntakeJobs({
    repository,
    transport,
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(again.published, 1);
  assert.equal(transport.messages.length, 2);
  assert.equal(transport.messages[1]?.visibilityTimeoutSeconds, 30);
});
