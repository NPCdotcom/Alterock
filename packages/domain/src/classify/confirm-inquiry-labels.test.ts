import { InMemoryAuditRepository } from "../audit/in-memory-audit-repository.js";
import assert from "node:assert/strict";
import test from "node:test";
import { acceptSourceEvent } from "../intake/accept-source-event.js";
import { processFetchCanonicalIssue } from "../intake/fetch-canonical-issue.js";
import { InMemoryIntakeRepository } from "../intake/in-memory-repository.js";
import type {
  BacklogIssueReader,
  CanonicalIssue,
  IntakeRuntimeConfig,
} from "../intake/types.js";
import { MockLabelAssigner } from "./assign-labels.js";
import { confirmInquiryLabels } from "./confirm-inquiry-labels.js";
import { processClassifyInquiry } from "./process-classify-inquiry.js";

const config: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [{ spaceKey: "ALTER", projectKey: "SUPPORT", productIds: [] }],
};

class MockBacklogReader implements BacklogIssueReader {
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
      title: "Login bug",
      body: "auth error",
      createdAt: "2026-12-01T00:00:00.000Z",
      createdBy: "user-1",
      sourceUrl: `https://alterbooth.backlog.com/view/${input.issueKey}`,
    };
  }
}

async function seedClassified(repository: InMemoryIntakeRepository) {
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-77",
      eventType: "issue.created",
      notificationId: "n-confirm-1",
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository,
  });
  assert.equal(accepted.kind, "accepted");
  const fetchJobId = [...repository.jobs.values()].find(
    (job) => job.type === "fetch-canonical-issue",
  )?.jobId;
  assert.ok(fetchJobId);
  const fetched = await processFetchCanonicalIssue({
    jobId: fetchJobId,
    workerId: "fetch-worker",
    repository,
    backlog: new MockBacklogReader(),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    throw new Error("expected succeeded");
  }
  const outbox = repository.outbox.find(
    (item) => item.aggregateId === fetched.inquiry.inquiryId,
  )!;
  const classified = await processClassifyInquiry({
    message: {
      outboxId: outbox.outboxId,
      eventType: "InquiryAccepted.v1",
      schemaVersion: "InquiryAcceptedQueue.v1",
      inquiryId: fetched.inquiry.inquiryId,
    },
    repository,
    assigner: new MockLabelAssigner(),
  });
  assert.equal(classified.kind, "classified");
  if (classified.kind !== "classified") {
    throw new Error("expected classified");
  }
  return classified.inquiry;
}

test("AC1 classify sets confirmation proposed", async () => {
  const repository = new InMemoryIntakeRepository();
  const inquiry = await seedClassified(repository);
  assert.equal(inquiry.labelConfirmationStatus, "proposed");
  assert.equal(inquiry.state, "classified");
});

test("AC2 confirm moves to labels_confirmed with actor", async () => {
  const repository = new InMemoryIntakeRepository();
  const inquiry = await seedClassified(repository);
  const result = await confirmInquiryLabels({
    inquiryId: inquiry.inquiryId,
    actor: "user:alice",
    repository,
    now: "2026-12-10T01:00:00.000Z",
  });
  assert.equal(result.kind, "confirmed");
  if (result.kind !== "confirmed") {
    return;
  }
  assert.equal(result.inquiry.labelConfirmationStatus, "confirmed");
  assert.equal(result.inquiry.state, "labels_confirmed");
  assert.equal(result.revised, false);
  const transition = repository.transitions.find(
    (item) => item.to === "labels_confirmed" && item.objectId === inquiry.inquiryId,
  );
  assert.equal(transition?.actor, "user:alice");
});

test("AC3 confirm can revise label set", async () => {
  const repository = new InMemoryIntakeRepository();
  const inquiry = await seedClassified(repository);
  const result = await confirmInquiryLabels({
    inquiryId: inquiry.inquiryId,
    actor: "user:bob",
    labels: [
      {
        labelId: "manual:topic.defect",
        labelKey: "topic.defect",
        confidence: 1,
      },
    ],
    repository,
  });
  assert.equal(result.kind, "confirmed");
  if (result.kind !== "confirmed") {
    return;
  }
  assert.equal(result.revised, true);
  assert.deepEqual(result.inquiry.labels, [
    {
      labelId: "manual:topic.defect",
      labelKey: "topic.defect",
      confidence: 1,
    },
  ]);
});

test("AC4 re-confirm is idempotent", async () => {
  const repository = new InMemoryIntakeRepository();
  const inquiry = await seedClassified(repository);
  const first = await confirmInquiryLabels({
    inquiryId: inquiry.inquiryId,
    actor: "user:alice",
    repository,
  });
  assert.equal(first.kind, "confirmed");
  const second = await confirmInquiryLabels({
    inquiryId: inquiry.inquiryId,
    actor: "user:alice",
    repository,
  });
  assert.equal(second.kind, "already_confirmed");
});

test("AC5 confirm without proposed is rejected", async () => {
  const repository = new InMemoryIntakeRepository();
  const pending = await confirmInquiryLabels({
    inquiryId: "00000000-0000-4000-8000-000000000099",
    actor: "user:alice",
    repository,
  });
  assert.equal(pending.kind, "not_found");

  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-88",
      eventType: "issue.created",
      notificationId: "n-confirm-2",
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository,
  });
  assert.equal(accepted.kind, "accepted");
  const fetchJobId = [...repository.jobs.values()].find(
    (job) => job.type === "fetch-canonical-issue",
  )?.jobId;
  assert.ok(fetchJobId);
  const fetched = await processFetchCanonicalIssue({
    jobId: fetchJobId,
    workerId: "fetch-worker",
    repository,
    backlog: new MockBacklogReader(),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    return;
  }
  const notProposed = await confirmInquiryLabels({
    inquiryId: fetched.inquiry.inquiryId,
    actor: "user:alice",
    repository,
  });
  assert.equal(notProposed.kind, "not_proposed");
});

test("the audit keeps the proposed labels, and sending the same ones is no revision", async () => {
  for (const drop of [false, true]) {
    const repository = new InMemoryIntakeRepository();
    const auditRepository = new InMemoryAuditRepository();
    const inquiry = await seedClassified(repository);
    const proposed = inquiry.labels.map((label) => label.labelKey);
    const labels = drop ? inquiry.labels.slice(1) : inquiry.labels;
    const result = await confirmInquiryLabels({
      inquiryId: inquiry.inquiryId,
      actor: "user:alice",
      labels,
      repository,
      auditRepository,
    });
    assert.ok(result.kind === "confirmed");
    assert.equal(result.revised, drop);
    const [record] = await auditRepository.listByInquiry({
      inquiryId: inquiry.inquiryId,
    });
    assert.deepEqual(record?.detail, {
      revised: drop,
      proposed,
      confirmed: labels.map((label) => label.labelKey),
    });
  }
});
