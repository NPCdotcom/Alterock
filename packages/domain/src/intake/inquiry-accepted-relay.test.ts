import assert from "node:assert/strict";
import test from "node:test";
import {
  InMemoryJobQueueTransport,
  publishPendingInquiryAcceptedEvents,
} from "./job-queue-publisher.js";
import { InMemoryIntakeRepository } from "./in-memory-repository.js";
import { processFetchCanonicalIssue } from "./fetch-canonical-issue.js";
import type { BacklogIssueReader, CanonicalIssue, IntakeRuntimeConfig } from "./types.js";
import { INQUIRY_ACCEPTED_QUEUE_NAME } from "./types.js";

const config: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [{ spaceKey: "ALTER", projectKey: "SUPPORT", productIds: [] }],
};

class MockBacklog implements BacklogIssueReader {
  async fetchCanonicalIssue(input: {
    tenantId: string;
    spaceKey: string;
    projectKey: string;
    issueKey: string;
  }): Promise<CanonicalIssue> {
    return {
      tenantId: input.tenantId,
      spaceKey: input.spaceKey,
      projectKey: input.projectKey,
      issueKey: input.issueKey,
      title: "t",
      body: "b",
      sourceUrl: `https://example/${input.issueKey}`,
      createdAt: "2026-12-01T00:00:00.000Z",
      createdBy: "u",
    };
  }
}

async function seedAcceptedOutbox(key: string) {
  const repository = new InMemoryIntakeRepository();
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
    sourceEventKey: `fp:accepted:${key}`,
    correlationId: `c-${key}`,
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(created.outcome, "created");
  if (created.outcome !== "created") {
    throw new Error("expected created");
  }

  const result = await processFetchCanonicalIssue({
    jobId: created.job.jobId,
    workerId: "w1",
    repository,
    backlog: new MockBacklog(),
    now: "2026-12-09T12:00:01.000Z",
  });
  assert.equal(result.kind, "succeeded");
  assert.equal(repository.outbox.length, 1);
  assert.equal(repository.outbox[0]?.state, "pending");
  return repository;
}

test("AC1 pending InquiryAccepted publishes to alterock-classify and becomes delivered", async () => {
  const repository = await seedAcceptedOutbox("a1");
  const transport = new InMemoryJobQueueTransport();

  const result = await publishPendingInquiryAcceptedEvents({
    repository,
    transport,
    now: "2026-12-09T12:00:02.000Z",
    relayId: "event-relay-1",
  });

  assert.equal(result.published, 1);
  assert.equal(transport.messages.length, 1);
  assert.equal(transport.messages[0]?.queueName, INQUIRY_ACCEPTED_QUEUE_NAME);
  assert.equal(transport.messages[0]?.message.schemaVersion, "InquiryAcceptedQueue.v1");
  assert.equal(repository.outbox[0]?.state, "delivered");
});

test("AC2 concurrent outbox claim elects a single winner", async () => {
  const repository = await seedAcceptedOutbox("a2");
  const results = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      repository.claimOutboxEventsForTransport({
        relayId: `er-${i}`,
        now: "2026-12-09T12:00:02.000Z",
        leaseMs: 30_000,
        limit: 1,
      }),
    ),
  );
  assert.equal(results.filter((batch) => batch.length === 1).length, 1);
});

test("AC3 lease blocks then expires for reclaim", async () => {
  const repository = await seedAcceptedOutbox("a3");
  const first = await repository.claimOutboxEventsForTransport({
    relayId: "er-a",
    now: "2026-12-09T12:00:02.000Z",
    leaseMs: 5_000,
  });
  assert.equal(first.length, 1);

  const blocked = await repository.claimOutboxEventsForTransport({
    relayId: "er-b",
    now: "2026-12-09T12:00:03.000Z",
    leaseMs: 30_000,
  });
  assert.equal(blocked.length, 0);

  const reclaimed = await repository.claimOutboxEventsForTransport({
    relayId: "er-b",
    now: "2026-12-09T12:00:08.000Z",
    leaseMs: 30_000,
  });
  assert.equal(reclaimed.length, 1);
  assert.equal(reclaimed[0]?.leaseOwner, "er-b");
});

test("AC4 send failure releases lease for retry", async () => {
  const repository = await seedAcceptedOutbox("a4");
  const transport = new InMemoryJobQueueTransport();
  transport.failNextSend = true;

  const failed = await publishPendingInquiryAcceptedEvents({
    repository,
    transport,
    now: "2026-12-09T12:00:02.000Z",
    relayId: "er-fail",
  });
  assert.equal(failed.failed, 1);
  assert.equal(repository.outbox[0]?.leaseOwner, undefined);
  assert.equal(repository.outbox[0]?.state, "pending");

  const ok = await publishPendingInquiryAcceptedEvents({
    repository,
    transport,
    now: "2026-12-09T12:00:03.000Z",
    relayId: "er-ok",
  });
  assert.equal(ok.published, 1);
});

test("AC5 delivered events are not reclaimed", async () => {
  const repository = await seedAcceptedOutbox("a5");
  await publishPendingInquiryAcceptedEvents({
    repository,
    transport: new InMemoryJobQueueTransport(),
    now: "2026-12-09T12:00:02.000Z",
    relayId: "er-done",
  });

  const again = await repository.claimOutboxEventsForTransport({
    relayId: "er-other",
    now: "2026-12-09T12:00:03.000Z",
    leaseMs: 30_000,
  });
  assert.equal(again.length, 0);
});
