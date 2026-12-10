import assert from "node:assert/strict";
import test from "node:test";
import { acceptSourceEvent } from "../intake/accept-source-event.js";
import { confirmInquiryLabels } from "../classify/confirm-inquiry-labels.js";
import { MockLabelAssigner } from "../classify/assign-labels.js";
import { processClassifyInquiry } from "../classify/process-classify-inquiry.js";
import { processFetchCanonicalIssue } from "../intake/fetch-canonical-issue.js";
import { InMemoryIntakeRepository } from "../intake/in-memory-repository.js";
import type {
  BacklogIssueReader,
  CanonicalIssue,
  IntakeRuntimeConfig,
} from "../intake/types.js";
import { InMemoryAnswerDraftRepository } from "../draft/in-memory-draft-repository.js";
import { generateAnswerDraft } from "../draft/generate-answer-draft.js";
import {
  decideAnswerDraftReview,
  submitAnswerDraft,
} from "../draft/review-answer-draft.js";
import { InMemoryKnowledgeDocumentRepository } from "../retrieval/in-memory-document-repository.js";
import { InMemoryKnowledgeGenerationRepository } from "../knowledge/in-memory-knowledge-generation-repository.js";
import { indexKnowledgeDocument } from "../retrieval/index-knowledge-document.js";
import {
  BacklogReflectionError,
  reflectApprovedAnswer,
} from "../reflection/reflect-approved-answer.js";
import { InMemoryAnswerReflectionRepository } from "../reflection/in-memory-reflection-repository.js";
import type { BacklogAnswerReflector } from "../reflection/types.js";
import { appendAuditRecord } from "./append-audit-record.js";
import { InMemoryAuditRepository } from "./in-memory-audit-repository.js";
import { listAuditRecords } from "./list-audit-records.js";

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

async function seedConfirmed(inquiries: InMemoryIntakeRepository, issueKey: string) {
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey,
      eventType: "issue.created",
      notificationId: `n-${issueKey}`,
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository: inquiries,
  });
  assert.equal(accepted.kind, "accepted");
  const fetchJobId = [...inquiries.jobs.values()].find(
    (job) =>
      job.type === "fetch-canonical-issue" &&
      (job.state === "queued" || job.state === "retry_wait"),
  )?.jobId;
  assert.ok(fetchJobId);
  const fetched = await processFetchCanonicalIssue({
    jobId: fetchJobId,
    workerId: `fetch-worker-${issueKey}`,
    repository: inquiries,
    backlog: new MockBacklogReader(),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    throw new Error(`fetch failed: ${fetched.kind}`);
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

test("AC1 Append creates immutable audit with actor correlation createdAt", async () => {
  const repository = new InMemoryAuditRepository();
  const result = await appendAuditRecord({
    tenantId: "alterbooth",
    inquiryId: "inq-1",
    correlationId: "corr-1",
    category: "decision",
    action: "labels.confirmed",
    actor: "user:alice",
    objectType: "Inquiry",
    objectId: "inq-1",
    productIds: ["prod-a"],
    repository,
    now: "2026-12-10T08:00:00.000Z",
  });
  assert.equal(result.kind, "appended");
  if (result.kind !== "appended") {
    return;
  }
  assert.ok(result.record.auditId);
  assert.equal(result.record.actor, "user:alice");
  assert.equal(result.record.correlationId, "corr-1");
  assert.equal(result.record.createdAt, "2026-12-10T08:00:00.000Z");
  assert.equal(repository.records.length, 1);
});

test("AC2 List by inquiryId returns chronological order", async () => {
  const repository = new InMemoryAuditRepository();
  await appendAuditRecord({
    tenantId: "alterbooth",
    inquiryId: "inq-1",
    correlationId: "c1",
    category: "decision",
    action: "first",
    actor: "user:a",
    objectType: "Inquiry",
    objectId: "inq-1",
    repository,
    now: "2026-12-10T08:00:02.000Z",
  });
  await appendAuditRecord({
    tenantId: "alterbooth",
    inquiryId: "inq-1",
    correlationId: "c0",
    category: "decision",
    action: "zeroth",
    actor: "user:a",
    objectType: "Inquiry",
    objectId: "inq-1",
    repository,
    now: "2026-12-10T08:00:00.000Z",
  });
  await appendAuditRecord({
    tenantId: "alterbooth",
    inquiryId: "inq-2",
    correlationId: "c2",
    category: "decision",
    action: "other",
    actor: "user:a",
    objectType: "Inquiry",
    objectId: "inq-2",
    repository,
    now: "2026-12-10T08:00:01.000Z",
  });

  const listed = await listAuditRecords({
    inquiryId: "inq-1",
    repository,
  });
  assert.equal(listed.kind, "listed");
  if (listed.kind !== "listed") {
    return;
  }
  assert.deepEqual(
    listed.records.map((r) => r.action),
    ["zeroth", "first"],
  );
});

test("AC3 productId filter returns matching rows only", async () => {
  const repository = new InMemoryAuditRepository();
  await appendAuditRecord({
    tenantId: "alterbooth",
    inquiryId: "inq-1",
    correlationId: "c1",
    category: "decision",
    action: "with-a",
    actor: "user:a",
    objectType: "Inquiry",
    objectId: "inq-1",
    productIds: ["prod-a"],
    repository,
  });
  await appendAuditRecord({
    tenantId: "alterbooth",
    inquiryId: "inq-1",
    correlationId: "c2",
    category: "decision",
    action: "with-b",
    actor: "user:a",
    objectType: "Inquiry",
    objectId: "inq-1",
    productIds: ["prod-b"],
    repository,
  });
  const listed = await listAuditRecords({
    inquiryId: "inq-1",
    productId: "prod-a",
    repository,
  });
  assert.equal(listed.kind, "listed");
  if (listed.kind !== "listed") {
    return;
  }
  assert.equal(listed.records.length, 1);
  assert.equal(listed.records[0]?.action, "with-a");
});

test("AC4 confirm / draft decide / reflect emit audit", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const audits = new InMemoryAuditRepository();
  const inquiry = await seedConfirmed(inquiries, "SUPPORT-audit-1");

  const confirmed = await confirmInquiryLabels({
    inquiryId: inquiry.inquiryId,
    actor: "user:alice",
    repository: inquiries,
    auditRepository: audits,
    now: "2026-12-10T08:10:00.000Z",
  });
  assert.equal(confirmed.kind, "confirmed");

  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  await indexKnowledgeDocument({
    tenantId: "alterbooth",
    homeId: "_company",
    title: "Auth",
    body: "reset",
    labelKeys: ["area.auth", "topic.defect"],
    source: { type: "wiki", externalId: "auth-audit" },
    repository: documents,
    generationRepository: generations,
  });
  const generated = await generateAnswerDraft({
    inquiryId: inquiry.inquiryId,
    actor: "user:alice",
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
    draftRepository: drafts,
  });
  assert.equal(generated.kind, "generated");
  if (generated.kind !== "generated") {
    return;
  }
  await submitAnswerDraft({
    draftId: generated.draft.draftId,
    actor: "user:alice",
    draftRepository: drafts,
  });
  const approved = await decideAnswerDraftReview({
    draftId: generated.draft.draftId,
    actor: "user:bob",
    decision: "approve",
    draftRepository: drafts,
    auditRepository: audits,
    now: "2026-12-10T08:11:00.000Z",
  });
  assert.equal(approved.kind, "approved");

  const reflections = new InMemoryAnswerReflectionRepository();
  const backlog: BacklogAnswerReflector = {
    async reflectAnswer() {
      return { externalCommentId: "c-1" };
    },
  };
  const reflected = await reflectApprovedAnswer({
    draftId: generated.draft.draftId,
    actor: "user:bob",
    draftRepository: drafts,
    inquiryRepository: inquiries,
    reflectionRepository: reflections,
    backlog,
    auditRepository: audits,
    now: "2026-12-10T08:12:00.000Z",
  });
  assert.equal(reflected.kind, "reflected");

  const failingBacklog: BacklogAnswerReflector = {
    async reflectAnswer() {
      throw new BacklogReflectionError("boom");
    },
  };
  // new draft path not needed — already reflected; use failed path via second inquiry
  const inquiry2 = await seedConfirmed(inquiries, "SUPPORT-audit-2");
  await confirmInquiryLabels({
    inquiryId: inquiry2.inquiryId,
    actor: "user:alice",
    repository: inquiries,
    auditRepository: audits,
  });
  const drafts2 = new InMemoryAnswerDraftRepository();
  const generated2 = await generateAnswerDraft({
    inquiryId: inquiry2.inquiryId,
    actor: "user:alice",
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
    draftRepository: drafts2,
  });
  assert.equal(generated2.kind, "generated");
  if (generated2.kind !== "generated") {
    return;
  }
  await submitAnswerDraft({
    draftId: generated2.draft.draftId,
    actor: "user:alice",
    draftRepository: drafts2,
  });
  await decideAnswerDraftReview({
    draftId: generated2.draft.draftId,
    actor: "user:bob",
    decision: "approve",
    draftRepository: drafts2,
    auditRepository: audits,
  });
  const failed = await reflectApprovedAnswer({
    draftId: generated2.draft.draftId,
    actor: "user:bob",
    draftRepository: drafts2,
    inquiryRepository: inquiries,
    reflectionRepository: new InMemoryAnswerReflectionRepository(),
    backlog: failingBacklog,
    auditRepository: audits,
    now: "2026-12-10T08:13:00.000Z",
  });
  assert.equal(failed.kind, "failed");

  const listed = await listAuditRecords({
    inquiryId: inquiry.inquiryId,
    repository: audits,
  });
  assert.equal(listed.kind, "listed");
  if (listed.kind !== "listed") {
    return;
  }
  const actions = listed.records.map((r) => r.action);
  assert.ok(actions.includes("labels.confirmed"));
  assert.ok(actions.includes("draft.approved"));
  assert.ok(actions.includes("reflection.succeeded"));

  const listed2 = await listAuditRecords({
    inquiryId: inquiry2.inquiryId,
    repository: audits,
  });
  assert.equal(listed2.kind, "listed");
  if (listed2.kind !== "listed") {
    return;
  }
  assert.ok(listed2.records.some((r) => r.action === "reflection.failed"));
});

test("AC5 repository exposes append and list only", async () => {
  const repository = new InMemoryAuditRepository();
  assert.equal(typeof repository.append, "function");
  assert.equal(typeof repository.listByInquiry, "function");
  assert.equal(
    "update" in repository || "delete" in repository || "remove" in repository,
    false,
  );
});
