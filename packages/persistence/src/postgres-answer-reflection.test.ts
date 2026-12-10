import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptSourceEvent,
  confirmInquiryLabels,
  decideAnswerDraftReview,
  generateAnswerDraft,
  InMemoryIntakeRepository,
  indexKnowledgeDocument,
  MockLabelAssigner,
  processClassifyInquiry,
  processFetchCanonicalIssue,
  reflectApprovedAnswer,
  reflectApprovedAnswerToGitHub,
  submitAnswerDraft,
  type BacklogAnswerReflector,
  type BacklogIssueReader,
  type CanonicalIssue,
  type GitHubAnswerReflector,
  type IntakeRuntimeConfig,
  InMemoryKnowledgeGenerationRepository,
} from "@alterock/domain";
import { newDb } from "pg-mem";
import { applyAnswerDraftMigrations } from "./migrate-answer-draft-schema.js";
import { applyAnswerReflectionMigrations } from "./migrate-answer-reflection-schema.js";
import { applyKnowledgeDocumentMigrations } from "./migrate-knowledge-document-schema.js";
import { PostgresAnswerDraftRepository } from "./postgres-answer-draft-repository.js";
import { PostgresAnswerReflectionRepository } from "./postgres-answer-reflection-repository.js";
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

class OkReflector implements BacklogAnswerReflector {
  async reflectAnswer(): Promise<{ externalCommentId: string }> {
    return { externalCommentId: "pg-comment-1" };
  }
}

test("Postgres answer reflection persist succeeded", async () => {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  await applyKnowledgeDocumentMigrations(pool);
  await applyAnswerDraftMigrations(pool);
  await applyAnswerReflectionMigrations(pool);

  const inquiries = new InMemoryIntakeRepository();
  const documents = new PostgresKnowledgeDocumentRepository(pool);
  const generations = new InMemoryKnowledgeGenerationRepository();
  const drafts = new PostgresAnswerDraftRepository(pool);
  const reflections = new PostgresAnswerReflectionRepository(pool);

  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-pg-reflect",
      eventType: "issue.created",
      notificationId: "n-pg-reflect",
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
    title: "Auth",
    body: "fix",
    labelKeys: ["area.auth", "topic.defect"],
    source: { type: "wiki", externalId: "auth-pg-reflect" },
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
  await decideAnswerDraftReview({
    draftId: generated.draft.draftId,
    actor: "user:bob",
    decision: "approve",
    draftRepository: drafts,
  });

  const reflected = await reflectApprovedAnswer({
    draftId: generated.draft.draftId,
    actor: "user:carol",
    draftRepository: drafts,
    inquiryRepository: inquiries,
    reflectionRepository: reflections,
    backlog: new OkReflector(),
  });
  assert.equal(reflected.kind, "reflected");
  if (reflected.kind !== "reflected") {
    return;
  }
  const loaded = await reflections.getByNaturalKey(reflected.reflection.naturalKey);
  assert.ok(loaded);
  assert.equal(loaded?.status, "succeeded");
  assert.equal(loaded?.externalCommentId, "pg-comment-1");
});

class OkGitHubReflector implements GitHubAnswerReflector {
  async reflectAnswer(): Promise<{ externalCommentId: string }> {
    return { externalCommentId: "pg-gh-comment-1" };
  }
}

test("Postgres github answer reflection persist succeeded", async () => {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  await applyKnowledgeDocumentMigrations(pool);
  await applyAnswerDraftMigrations(pool);
  await applyAnswerReflectionMigrations(pool);

  const inquiries = new InMemoryIntakeRepository();
  const documents = new PostgresKnowledgeDocumentRepository(pool);
  const generations = new InMemoryKnowledgeGenerationRepository();
  const drafts = new PostgresAnswerDraftRepository(pool);
  const reflections = new PostgresAnswerReflectionRepository(pool);

  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-pg-gh-reflect",
      eventType: "issue.created",
      notificationId: "n-pg-gh-reflect",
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
    title: "Auth",
    body: "fix",
    labelKeys: ["area.auth", "topic.defect"],
    source: { type: "wiki", externalId: "auth-pg-gh-reflect" },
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
  await decideAnswerDraftReview({
    draftId: generated.draft.draftId,
    actor: "user:bob",
    decision: "approve",
    draftRepository: drafts,
  });
  const prepared = await inquiries.prepareExternalLinkCreating({
    inquiry: fetched.inquiry,
    marker: `alterock:${fetched.inquiry.inquiryId}`,
    correlationId: "corr-pg-gh",
    now: "2026-12-10T05:00:00.000Z",
  });
  assert.equal(prepared.outcome, "prepared");
  await inquiries.finalizeExternalLink({
    linkId: prepared.link.linkId,
    version: prepared.link.version,
    externalNumber: 99,
    externalUrl: "https://github.com/NPCdotcom/Alterock/issues/99",
    correlationId: "corr-pg-gh",
    now: "2026-12-10T05:00:01.000Z",
  });

  const reflected = await reflectApprovedAnswerToGitHub({
    draftId: generated.draft.draftId,
    actor: "user:carol",
    draftRepository: drafts,
    inquiryRepository: inquiries,
    reflectionRepository: reflections,
    github: new OkGitHubReflector(),
  });
  assert.equal(reflected.kind, "reflected");
  if (reflected.kind !== "reflected") {
    return;
  }
  const loaded = await reflections.getLatestForDraft(
    generated.draft.draftId,
    "github",
  );
  assert.ok(loaded);
  assert.equal(loaded?.target, "github");
  assert.equal(loaded?.status, "succeeded");
  assert.equal(loaded?.externalCommentId, "pg-gh-comment-1");
});
