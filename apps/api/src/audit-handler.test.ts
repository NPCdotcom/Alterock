import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptSourceEvent,
  appendAuditRecord,
  confirmInquiryLabels,
  InMemoryAuditRepository,
  InMemoryIntakeRepository,
  MockLabelAssigner,
  processClassifyInquiry,
  processFetchCanonicalIssue,
  type BacklogIssueReader,
  type CanonicalIssue,
  type IntakeRuntimeConfig,
} from "@alterock/domain";
import { handleListAuditForInquiry } from "./audit-handler.js";

const config: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [{ spaceKey: "ALTER", projectKey: "SUPPORT", productIds: ["prod-a"] }],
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

async function seedConfirmed(inquiries: InMemoryIntakeRepository) {
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-audit-api-1",
      eventType: "issue.created",
      notificationId: "n-audit-api-1",
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository: inquiries,
  });
  assert.equal(accepted.kind, "accepted");
  const fetchJobId = [...inquiries.jobs.values()].find(
    (job) => job.type === "fetch-canonical-issue",
  )?.jobId;
  assert.ok(fetchJobId);
  const fetched = await processFetchCanonicalIssue({
    jobId: fetchJobId,
    workerId: "fetch-worker",
    repository: inquiries,
    backlog: new MockBacklogReader(),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    throw new Error("fetch failed");
  }
  const outbox = inquiries.outbox.find(
    (item) => item.aggregateId === fetched.inquiry.inquiryId,
  )!;
  await processClassifyInquiry({
    message: {
      outboxId: outbox.outboxId,
      eventType: "InquiryAccepted.v1",
      schemaVersion: "InquiryAcceptedQueue.v1",
      inquiryId: fetched.inquiry.inquiryId,
    },
    repository: inquiries,
    assigner: new MockLabelAssigner(),
  });
  return fetched.inquiry;
}

test("AC1 GET audit returns chronological records for inquiry", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const audits = new InMemoryAuditRepository();
  const inquiry = await seedConfirmed(inquiries);

  await confirmInquiryLabels({
    inquiryId: inquiry.inquiryId,
    actor: "user:alice",
    repository: inquiries,
    auditRepository: audits,
    now: "2026-12-10T08:20:00.000Z",
  });
  await appendAuditRecord({
    tenantId: inquiry.tenantId,
    inquiryId: inquiry.inquiryId,
    correlationId: "extra",
    category: "decision",
    action: "draft.approved",
    actor: "user:bob",
    objectType: "AnswerDraft",
    objectId: "draft-x",
    productIds: inquiry.productIds,
    repository: audits,
    now: "2026-12-10T08:21:00.000Z",
  });

  const result = await handleListAuditForInquiry(inquiry.inquiryId, {
    audits,
    inquiries,
  });
  assert.equal(result.status, 200);
  if (result.status !== 200) {
    return;
  }
  assert.equal(result.body.inquiryId, inquiry.inquiryId);
  assert.ok(result.body.records.length >= 2);
  assert.deepEqual(
    result.body.records.map((r) => r.action),
    ["labels.confirmed", "draft.approved"],
  );
});

test("AC2 productId filter and 404 for missing inquiry", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const audits = new InMemoryAuditRepository();
  const inquiry = await seedConfirmed(inquiries);
  await appendAuditRecord({
    tenantId: inquiry.tenantId,
    inquiryId: inquiry.inquiryId,
    correlationId: "c1",
    category: "decision",
    action: "with-a",
    actor: "user:a",
    objectType: "Inquiry",
    objectId: inquiry.inquiryId,
    productIds: ["prod-a"],
    repository: audits,
  });
  await appendAuditRecord({
    tenantId: inquiry.tenantId,
    inquiryId: inquiry.inquiryId,
    correlationId: "c2",
    category: "decision",
    action: "with-b",
    actor: "user:a",
    objectType: "Inquiry",
    objectId: inquiry.inquiryId,
    productIds: ["prod-b"],
    repository: audits,
  });

  const filtered = await handleListAuditForInquiry(
    inquiry.inquiryId,
    { audits, inquiries },
    { productId: "prod-a" },
  );
  assert.equal(filtered.status, 200);
  if (filtered.status !== 200) {
    return;
  }
  assert.equal(filtered.body.records.length, 1);
  assert.equal(filtered.body.records[0]?.action, "with-a");

  const missing = await handleListAuditForInquiry(
    "00000000-0000-4000-8000-000000000099",
    { audits, inquiries },
  );
  assert.equal(missing.status, 404);
});
