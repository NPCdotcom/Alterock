import assert from "node:assert/strict";
import test from "node:test";
import { acceptSourceEvent } from "./accept-source-event.js";
import {
  classifyFetchFailure,
  computeBackoffDelayMs,
} from "./classify-failure.js";
import { FetchConnectorError, processFetchCanonicalIssue } from "./fetch-canonical-issue.js";
import { InMemoryIntakeRepository } from "./in-memory-repository.js";
import type {
  BacklogIssueReader,
  CanonicalIssue,
  IntakeRuntimeConfig,
} from "./types.js";

test("AC1 backoff delay doubles with attempts when jitter is disabled", () => {
  const d1 = computeBackoffDelayMs({ attempts: 1, jitterRatio: 0 });
  const d2 = computeBackoffDelayMs({ attempts: 2, jitterRatio: 0 });
  const d3 = computeBackoffDelayMs({ attempts: 3, jitterRatio: 0 });
  assert.equal(d1, 1_000);
  assert.equal(d2, 2_000);
  assert.equal(d3, 4_000);
  const capped = computeBackoffDelayMs({
    attempts: 20,
    jitterRatio: 0,
    maxMs: 60_000,
  });
  assert.equal(capped, 60_000);
});

test("AC2 retryable failure records retry_wait + nextAttemptAt", () => {
  const now = "2026-12-09T12:00:00.000Z";
  const result = classifyFetchFailure({
    category: "transient_dependency",
    attempts: 1,
    now,
    jitterRatio: 0,
  });
  assert.equal(result.nextState, "retry_wait");
  assert.equal(result.delayMs, 1_000);
  assert.equal(result.nextAttemptAt, "2026-12-09T12:00:01.000Z");
});

test("AC3 claim before nextAttemptAt is lost; after is claimed", async () => {
  const repository = new InMemoryIntakeRepository();
  const accepted = await repository.acceptAtomic({
    event: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-1",
      eventType: "issue.created",
    },
    routing: {
      productIds: [],
      githubTarget: { provider: "github", repository: "NPCdotcom/Alterock" },
    },
    sourceEventKey: "k-backoff",
    correlationId: "c1",
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(accepted.outcome, "created");
  if (accepted.outcome !== "created") {
    throw new Error("expected created");
  }

  const claimed = await repository.claimJob({
    jobId: accepted.job.jobId,
    workerId: "w1",
    now: "2026-12-09T12:00:00.000Z",
    leaseMs: 30_000,
  });
  assert.equal(claimed.outcome, "claimed");
  if (claimed.outcome !== "claimed") {
    throw new Error("expected claimed");
  }

  const failed = await repository.failFetchJob({
    jobId: claimed.job.jobId,
    version: claimed.job.version,
    now: "2026-12-09T12:00:00.000Z",
    correlationId: "c1",
    category: "transient_dependency",
    nextState: "retry_wait",
    nextAttemptAt: "2026-12-09T12:00:10.000Z",
  });
  assert.equal(failed?.state, "retry_wait");
  assert.equal(failed?.nextAttemptAt, "2026-12-09T12:00:10.000Z");

  const early = await repository.claimJob({
    jobId: claimed.job.jobId,
    workerId: "w2",
    now: "2026-12-09T12:00:05.000Z",
    leaseMs: 30_000,
  });
  assert.equal(early.outcome, "lost");

  const ready = await repository.claimJob({
    jobId: claimed.job.jobId,
    workerId: "w2",
    now: "2026-12-09T12:00:10.000Z",
    leaseMs: 30_000,
  });
  assert.equal(ready.outcome, "claimed");
  if (ready.outcome === "claimed") {
    assert.equal(ready.job.nextAttemptAt, undefined);
  }
});

test("AC4 maxAttempts yields poison without nextAttemptAt", () => {
  const result = classifyFetchFailure({
    category: "transient_dependency",
    attempts: 5,
    now: "2026-12-09T12:00:00.000Z",
    maxAttempts: 5,
    jitterRatio: 0,
  });
  assert.equal(result.nextState, "poison");
  assert.equal(result.nextAttemptAt, undefined);
});

test("AC5 fetch path persists nextAttemptAt on transient failure", async () => {
  const repository = new InMemoryIntakeRepository();
  const config: IntakeRuntimeConfig = {
    tenantId: "alterbooth",
    webhookSecret: "secret-1",
    companyGithubDefault: {
      provider: "github",
      repository: "NPCdotcom/Alterock",
    },
    allowlist: [{ spaceKey: "ALTER", projectKey: "SUPPORT", productIds: [] }],
  };

  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-9",
      eventType: "issue.created",
      notificationId: "n-bo",
      title: "t",
      body: "b",
    },
    providedSecret: "secret-1",
    config,
    repository,
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(accepted.kind, "accepted");
  const jobId = [...repository.jobs.values()][0]?.jobId;
  assert.ok(jobId);

  const backlog: BacklogIssueReader = {
    async fetchCanonicalIssue(): Promise<CanonicalIssue> {
      throw new FetchConnectorError("transient_dependency", "timeout");
    },
  };

  const result = await processFetchCanonicalIssue({
    jobId,
    workerId: "w1",
    repository,
    backlog,
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(result.kind, "retry_wait");
  const job = await repository.getJob(jobId);
  assert.equal(job?.state, "retry_wait");
  assert.ok(job?.nextAttemptAt);
  assert.ok(Date.parse(job!.nextAttemptAt!) > Date.parse("2026-12-09T12:00:00.000Z"));
});
