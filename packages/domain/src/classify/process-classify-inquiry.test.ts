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
      title: "Login 不具合で認証できない",
      body: "password reset も失敗する bug",
      createdAt: "2026-12-01T00:00:00.000Z",
      createdBy: "user-1",
      sourceUrl: `https://alterbooth.backlog.com/view/${input.issueKey}`,
    };
  }
}

async function seedPendingInquiry(repository: InMemoryIntakeRepository) {
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-99",
      eventType: "issue.created",
      notificationId: "n-classify-1",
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
  return fetched.inquiry;
}

test("AC1 pending inquiry becomes classified with mock labels", async () => {
  const repository = new InMemoryIntakeRepository();
  const inquiry = await seedPendingInquiry(repository);
  const outbox = repository.outbox.find((item) => item.aggregateId === inquiry.inquiryId);
  assert.ok(outbox);

  const result = await processClassifyInquiry({
    message: {
      outboxId: outbox.outboxId,
      eventType: "InquiryAccepted.v1",
      schemaVersion: "InquiryAcceptedQueue.v1",
      inquiryId: inquiry.inquiryId,
    },
    repository,
    assigner: new MockLabelAssigner(),
    now: "2026-12-09T12:00:00.000Z",
  });

  assert.equal(result.kind, "classified");
  if (result.kind !== "classified") {
    return;
  }
  assert.equal(result.inquiry.classificationStatus, "classified");
  assert.equal(result.inquiry.labelConfirmationStatus, "proposed");
  assert.equal(result.inquiry.state, "classified");
  assert.ok(result.inquiry.labels.some((label) => label.labelKey === "topic.defect"));
  assert.ok(result.inquiry.labels.some((label) => label.labelKey === "area.auth"));
});

test("AC2 already classified is idempotent", async () => {
  const repository = new InMemoryIntakeRepository();
  const inquiry = await seedPendingInquiry(repository);
  const outbox = repository.outbox.find((item) => item.aggregateId === inquiry.inquiryId)!;
  const message = {
    outboxId: outbox.outboxId,
    eventType: "InquiryAccepted.v1" as const,
    schemaVersion: "InquiryAcceptedQueue.v1" as const,
    inquiryId: inquiry.inquiryId,
  };

  const first = await processClassifyInquiry({
    message,
    repository,
    assigner: new MockLabelAssigner(),
  });
  assert.equal(first.kind, "classified");

  const second = await processClassifyInquiry({
    message,
    repository,
    assigner: new MockLabelAssigner(),
  });
  assert.equal(second.kind, "already_classified");
});

test("AC3 rejected for bad message", async () => {
  const repository = new InMemoryIntakeRepository();
  const result = await processClassifyInquiry({
    message: { schemaVersion: "nope" },
    repository,
    assigner: new MockLabelAssigner(),
  });
  assert.equal(result.kind, "rejected");
});

test("AC4 unknown inquiryId is not_found", async () => {
  const repository = new InMemoryIntakeRepository();
  const result = await processClassifyInquiry({
    message: {
      outboxId: "00000000-0000-4000-8000-000000000001",
      eventType: "InquiryAccepted.v1",
      schemaVersion: "InquiryAcceptedQueue.v1",
      inquiryId: "00000000-0000-4000-8000-000000000099",
    },
    repository,
    assigner: new MockLabelAssigner(),
  });
  assert.equal(result.kind, "not_found");
});
