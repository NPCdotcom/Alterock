import assert from "node:assert/strict";
import test from "node:test";
import { acceptSourceEvent } from "./accept-source-event.js";
import {
  FetchConnectorError,
  processFetchCanonicalIssue,
} from "./fetch-canonical-issue.js";
import { InMemoryIntakeRepository } from "./in-memory-repository.js";
import type {
  BacklogIssueReader,
  CanonicalIssue,
  IntakeRuntimeConfig,
  RawBacklogWebhook,
} from "./types.js";

const baseConfig: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [{ spaceKey: "ALTER", projectKey: "SUPPORT", productIds: [] }],
};

const validRaw: RawBacklogWebhook = {
  tenantId: "alterbooth",
  spaceKey: "ALTER",
  projectKey: "SUPPORT",
  issueKey: "SUPPORT-12",
  eventType: "issue.created",
  notificationId: "n-100",
  title: "webhook title should not win",
  body: "webhook body should not win",
};

class MockBacklogReader implements BacklogIssueReader {
  failWith: FetchConnectorError | null = null;
  calls = 0;

  async fetchCanonicalIssue(input: {
    tenantId: string;
    spaceKey: string;
    projectKey: string;
    issueKey: string;
  }): Promise<CanonicalIssue> {
    this.calls += 1;
    if (this.failWith) {
      throw this.failWith;
    }
    return {
      tenantId: input.tenantId,
      spaceKey: input.spaceKey,
      projectKey: input.projectKey,
      issueKey: input.issueKey,
      title: "canonical title",
      body: "canonical body",
      createdAt: "2026-12-01T00:00:00.000Z",
      createdBy: "user-1",
      sourceUrl: `https://alterbooth.backlog.com/view/${input.issueKey}`,
    };
  }
}

async function seedJob(repository: InMemoryIntakeRepository): Promise<string> {
  const accepted = await acceptSourceEvent({
    raw: validRaw,
    providedSecret: "secret-1",
    config: baseConfig,
    repository,
    correlationId: "corr-fetch-1",
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(accepted.kind, "accepted");
  const job = [...repository.jobs.values()][0];
  assert.ok(job);
  return job.jobId;
}

test("AC1 ClaimJob: concurrent claims elect a single winner", async () => {
  const repository = new InMemoryIntakeRepository();
  const jobId = await seedJob(repository);
  const backlog = new MockBacklogReader();

  const results = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      processFetchCanonicalIssue({
        jobId,
        workerId: `worker-${i}`,
        repository,
        backlog,
        now: "2026-12-09T12:01:00.000Z",
      }),
    ),
  );

  const succeeded = results.filter((item) => item.kind === "succeeded");
  const lost = results.filter((item) => item.kind === "lost_claim");
  assert.equal(succeeded.length, 1);
  assert.equal(lost.length, 7);
  assert.equal(backlog.calls, 1);
  assert.equal([...repository.jobs.values()][0]?.state, "succeeded");
});

test("AC2 FetchCanonicalIssue: uses connector canonical, not webhook title/body", async () => {
  const repository = new InMemoryIntakeRepository();
  const jobId = await seedJob(repository);
  const backlog = new MockBacklogReader();

  const result = await processFetchCanonicalIssue({
    jobId,
    workerId: "worker-a",
    repository,
    backlog,
    now: "2026-12-09T12:01:00.000Z",
  });

  assert.equal(result.kind, "succeeded");
  if (result.kind === "succeeded") {
    assert.equal(result.inquiry.title, "canonical title");
    assert.equal(result.inquiry.body, "canonical body");
    assert.notEqual(result.inquiry.title, validRaw.title);
    assert.notEqual(result.inquiry.body, validRaw.body);
  }
});

test("AC3 ResolveInquiry: same natural key yields one inquiry", async () => {
  const repository = new InMemoryIntakeRepository();
  const firstJobId = await seedJob(repository);
  const backlog = new MockBacklogReader();

  const first = await processFetchCanonicalIssue({
    jobId: firstJobId,
    workerId: "worker-a",
    repository,
    backlog,
    now: "2026-12-09T12:01:00.000Z",
  });
  assert.equal(first.kind, "succeeded");

  const firstEvent = [...repository.events.values()][0];
  assert.ok(firstEvent);
  const secondSourceEventKey = `${firstEvent.sourceEventKey}:replay`;
  repository.events.set(secondSourceEventKey, {
    ...firstEvent,
    sourceEventKey: secondSourceEventKey,
    receiptId: "receipt-2",
    correlationId: "corr-fetch-2",
    state: "accepted",
  });
  const secondJobId = "job-2";
  repository.jobs.set(secondJobId, {
    jobId: secondJobId,
    idempotencyKey: `fetch-canonical-issue:${secondSourceEventKey}:1`,
    type: "fetch-canonical-issue",
    sourceEventKey: secondSourceEventKey,
    state: "queued",
    attempts: 0,
    version: 1,
    createdAt: "2026-12-09T12:02:00.000Z",
    updatedAt: "2026-12-09T12:02:00.000Z",
  });

  const second = await processFetchCanonicalIssue({
    jobId: secondJobId,
    workerId: "worker-b",
    repository,
    backlog,
    now: "2026-12-09T12:03:00.000Z",
  });

  assert.equal(second.kind, "succeeded");
  assert.equal(repository.inquiries.size, 1);
  if (first.kind === "succeeded" && second.kind === "succeeded") {
    assert.equal(second.inquiry.inquiryId, first.inquiry.inquiryId);
    assert.equal(second.created, false);
  }
});

test("AC4 PublishInquiryAccepted: inquiry and outbox are recorded together", async () => {
  const repository = new InMemoryIntakeRepository();
  const jobId = await seedJob(repository);
  const backlog = new MockBacklogReader();

  const result = await processFetchCanonicalIssue({
    jobId,
    workerId: "worker-a",
    repository,
    backlog,
    now: "2026-12-09T12:01:00.000Z",
  });

  assert.equal(result.kind, "succeeded");
  assert.equal(repository.outbox.length, 1);
  if (result.kind === "succeeded") {
    assert.equal(result.outboxPayload.schemaVersion, "InquiryAccepted.v1");
    assert.equal(result.outboxPayload.inquiryId, result.inquiry.inquiryId);
    assert.equal(result.outboxPayload.title, "canonical title");
    assert.equal(result.outboxPayload.classificationStatus, "pending");
    assert.deepEqual(result.outboxPayload.productIds, []);
    assert.equal(result.outboxPayload.shareScope, "company");
  }
  assert.equal(
    repository.outbox[0]?.aggregateId,
    result.kind === "succeeded" ? result.inquiry.inquiryId : "",
  );
});

test("AC5 ClassifyFailure: transient -> retry_wait, permanent -> poison", async () => {
  const transientRepo = new InMemoryIntakeRepository();
  const transientJobId = await seedJob(transientRepo);
  const transientBacklog = new MockBacklogReader();
  transientBacklog.failWith = new FetchConnectorError(
    "transient_dependency",
    "backlog timeout",
  );

  const transient = await processFetchCanonicalIssue({
    jobId: transientJobId,
    workerId: "worker-a",
    repository: transientRepo,
    backlog: transientBacklog,
    now: "2026-12-09T12:01:00.000Z",
  });
  assert.equal(transient.kind, "retry_wait");
  assert.equal([...transientRepo.jobs.values()][0]?.state, "retry_wait");

  const poisonRepo = new InMemoryIntakeRepository();
  const poisonJobId = await seedJob(poisonRepo);
  const poisonBacklog = new MockBacklogReader();
  poisonBacklog.failWith = new FetchConnectorError(
    "source_not_found",
    "issue missing",
  );

  const poison = await processFetchCanonicalIssue({
    jobId: poisonJobId,
    workerId: "worker-a",
    repository: poisonRepo,
    backlog: poisonBacklog,
    now: "2026-12-09T12:01:00.000Z",
  });
  assert.equal(poison.kind, "poison");
  assert.equal([...poisonRepo.jobs.values()][0]?.state, "poison");
});
