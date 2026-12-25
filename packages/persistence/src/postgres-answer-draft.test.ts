import assert from "node:assert/strict";
import test from "node:test";
import {
  confirmInquiryLabels,
  generateAnswerDraft,
  InMemoryIntakeRepository,
  indexKnowledgeDocument,
  MockLabelAssigner,
  processClassifyInquiry,
  processFetchCanonicalIssue,
  acceptSourceEvent,
  submitAnswerDraft,
  decideAnswerDraftReview,
  type BacklogIssueReader,
  type CanonicalIssue,
  type IntakeRuntimeConfig,
  InMemoryKnowledgeGenerationRepository,
} from "@alterock/domain";
import { newDb } from "pg-mem";
import { applyAnswerDraftMigrations } from "./migrate-answer-draft-schema.js";
import { applyKnowledgeDocumentMigrations } from "./migrate-knowledge-document-schema.js";
import { PostgresAnswerDraftRepository } from "./postgres-answer-draft-repository.js";
import { PostgresKnowledgeDocumentRepository } from "./postgres-knowledge-document-repository.js";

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
      sourceUrl: `https://example/${input.issueKey}`,
    };
  }
}

test("Postgres answer draft generate and approve", async () => {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  await applyKnowledgeDocumentMigrations(pool);
  await applyAnswerDraftMigrations(pool);

  const inquiries = new InMemoryIntakeRepository();
  const documents = new PostgresKnowledgeDocumentRepository(pool);
  const generations = new InMemoryKnowledgeGenerationRepository();
  const drafts = new PostgresAnswerDraftRepository(pool);

  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-pg-draft",
      eventType: "issue.created",
      notificationId: "n-pg-draft",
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
    workerId: "w",
    repository: inquiries,
    backlog: new MockBacklogReader(),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    return;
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
  await confirmInquiryLabels({
    inquiryId: fetched.inquiry.inquiryId,
    actor: "user:alice",
    repository: inquiries,
  });
  await indexKnowledgeDocument({
    tenantId: "alterbooth",
    homeId: "_company",
    title: "Auth FAQ",
    body: "reset password",
    labelKeys: ["area.auth", "topic.defect"],
    source: { type: "wiki", externalId: "faq" },
    repository: documents,
    generationRepository: generations,
  });

  const generated = await generateAnswerDraft({
    inquiryId: fetched.inquiry.inquiryId,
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
  });
  assert.equal(approved.kind, "approved");
  const reloaded = await drafts.getDraft(generated.draft.draftId);
  assert.equal(reloaded?.status, "approved");
});

test("Postgres review comments, summaries and conditional save", async () => {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  await applyAnswerDraftMigrations(pool);
  const repository = new PostgresAnswerDraftRepository(pool);
  const inquiryId = "6f1c5894-8295-431c-a1bf-2266ade4805d";
  const other = "7f1c5894-8295-431c-a1bf-2266ade4805d";
  const draft = await repository.createDraft({
    draftId: "8f1c5894-8295-431c-a1bf-2266ade4805d",
    inquiryId,
    tenantId: "alterbooth",
    status: "in_review",
    title: "Re",
    segments: [],
    searchCriteriaLabelKeys: [],
    createdBy: "user:a",
    updatedBy: "user:a",
    createdAt: "2026-12-25T00:00:00.000Z",
    updatedAt: "2026-12-25T00:00:00.123Z",
  });
  const comment = {
    commentId: "9f1c5894-8295-431c-a1bf-2266ade4805d",
    inquiryId,
    draftId: draft.draftId,
    tenantId: "alterbooth",
    actor: "user:b",
    verdict: "good" as const,
    body: "ok",
    createdAt: "2026-12-25T01:00:00.000Z",
  };
  await repository.addReviewComment(comment);
  await repository.addReviewComment(comment);
  assert.deepEqual(await repository.listReviewComments(inquiryId), [comment]);

  const summaries = await repository.listReviewSummaries([inquiryId, other]);
  assert.equal(summaries.get(inquiryId)?.commentCount, 1);
  assert.equal(summaries.get(inquiryId)?.draft?.draftId, draft.draftId);
  assert.deepEqual(summaries.get(other), { commentCount: 0 });

  const next = { ...draft, title: "New", updatedAt: "2026-12-25T02:00:00.000Z" };
  assert.equal(
    await repository.saveDraft(next, {
      expectedUpdatedAt: "2026-12-24T00:00:00.000Z",
    }),
    null,
  );
  const saved = await repository.saveDraft(next, {
    expectedUpdatedAt: draft.updatedAt,
  });
  assert.equal(saved?.title, "New");
});
