import { InMemoryKnowledgeGenerationRepository } from "../knowledge/in-memory-knowledge-generation-repository.js";
import assert from "node:assert/strict";
import test from "node:test";
import { MockLabelAssigner } from "../classify/assign-labels.js";
import { confirmInquiryLabels } from "../classify/confirm-inquiry-labels.js";
import { processClassifyInquiry } from "../classify/process-classify-inquiry.js";
import { generateAnswerDraft } from "../draft/generate-answer-draft.js";
import { InMemoryAnswerDraftRepository } from "../draft/in-memory-draft-repository.js";
import {
  decideAnswerDraftReview,
  submitAnswerDraft,
} from "../draft/review-answer-draft.js";
import { acceptSourceEvent } from "../intake/accept-source-event.js";
import { processFetchCanonicalIssue } from "../intake/fetch-canonical-issue.js";
import { InMemoryIntakeRepository } from "../intake/in-memory-repository.js";
import type {
  BacklogIssueReader,
  CanonicalIssue,
  IntakeRuntimeConfig,
} from "../intake/types.js";
import { InMemoryKnowledgeDocumentRepository } from "../retrieval/in-memory-document-repository.js";
import { indexKnowledgeDocument } from "../retrieval/index-knowledge-document.js";
import { InMemoryAnswerReflectionRepository } from "./in-memory-reflection-repository.js";
import {
  GitHubReflectionError,
  reflectApprovedAnswerToGitHub,
} from "./reflect-approved-answer-to-github.js";
import type { GitHubAnswerReflector } from "./types.js";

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

class RecordingGitHubReflector implements GitHubAnswerReflector {
  readonly calls: Array<{
    repository: string;
    issueNumber: number;
    body: string;
    idempotencyKey: string;
  }> = [];
  nextError: Error | null = null;
  nextCommentId = "gh-comment-1";

  async reflectAnswer(input: {
    repository: string;
    issueNumber: number;
    body: string;
    idempotencyKey: string;
  }): Promise<{ externalCommentId: string }> {
    if (this.nextError) {
      const error = this.nextError;
      this.nextError = null;
      throw error;
    }
    this.calls.push(input);
    return { externalCommentId: this.nextCommentId };
  }
}

async function seedApprovedWithLink(input: {
  inquiries: InMemoryIntakeRepository;
  drafts: InMemoryAnswerDraftRepository;
  issueKey: string;
  notificationId: string;
  link?: boolean;
}) {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: input.issueKey,
      eventType: "issue.created",
      notificationId: input.notificationId,
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository: input.inquiries,
  });
  assert.equal(accepted.kind, "accepted");
  const fetchJobId = [...input.inquiries.jobs.values()].find(
    (job) => job.type === "fetch-canonical-issue" && job.state === "queued",
  )?.jobId;
  assert.ok(fetchJobId);
  const fetched = await processFetchCanonicalIssue({
    jobId: fetchJobId,
    workerId: "fetch-worker",
    repository: input.inquiries,
    backlog: new MockBacklogReader(),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    throw new Error("expected succeeded");
  }
  const outbox = input.inquiries.outbox.find(
    (item) => item.aggregateId === fetched.inquiry.inquiryId,
  )!;
  await processClassifyInquiry({
    message: {
      outboxId: outbox.outboxId,
      eventType: "InquiryAccepted.v1",
      schemaVersion: "InquiryAcceptedQueue.v1",
      inquiryId: fetched.inquiry.inquiryId,
    },
    repository: input.inquiries,
    assigner: new MockLabelAssigner(),
  });
  await confirmInquiryLabels({
    inquiryId: fetched.inquiry.inquiryId,
    actor: "user:alice",
    repository: input.inquiries,
  });
  await indexKnowledgeDocument({
    tenantId: "alterbooth",
    homeId: "_company",
    title: "Auth playbook",
    body: "Reset password",
    labelKeys: ["area.auth", "topic.defect"],
    source: { type: "wiki", externalId: `auth-${input.issueKey}` },
    repository: documents,
    generationRepository: generations,
  });
  const generated = await generateAnswerDraft({
    inquiryId: fetched.inquiry.inquiryId,
    actor: "user:alice",
    inquiryRepository: input.inquiries,
    documentRepository: documents,
    generationRepository: generations,
    draftRepository: input.drafts,
  });
  assert.equal(generated.kind, "generated");
  if (generated.kind !== "generated") {
    throw new Error("expected generated");
  }
  await submitAnswerDraft({
    draftId: generated.draft.draftId,
    actor: "user:alice",
    draftRepository: input.drafts,
  });
  const approved = await decideAnswerDraftReview({
    draftId: generated.draft.draftId,
    actor: "user:bob",
    decision: "approve",
    draftRepository: input.drafts,
  });
  assert.equal(approved.kind, "approved");
  if (approved.kind !== "approved") {
    throw new Error("expected approved");
  }

  if (input.link !== false) {
    const prepared = await input.inquiries.prepareExternalLinkCreating({
      inquiry: fetched.inquiry,
      marker: `alterock:${fetched.inquiry.inquiryId}`,
      correlationId: `corr-${input.issueKey}`,
      now: "2026-12-10T05:00:00.000Z",
    });
    assert.ok(
      prepared.outcome === "prepared" || prepared.outcome === "already_linked",
    );
    const finalized = await input.inquiries.finalizeExternalLink({
      linkId: prepared.link.linkId,
      externalNumber: 42,
      externalUrl: "https://github.com/NPCdotcom/Alterock/issues/42",
      correlationId: `corr-${input.issueKey}`,
      now: "2026-12-10T05:00:01.000Z",
      version: prepared.link.version,
    });
    assert.ok(finalized);
    assert.equal(finalized?.state, "linked");
  }

  return { inquiryId: fetched.inquiry.inquiryId, draft: approved.draft };
}

test("AC1 reflect approved draft to linked GitHub", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const reflections = new InMemoryAnswerReflectionRepository();
  const github = new RecordingGitHubReflector();
  const seeded = await seedApprovedWithLink({
    inquiries,
    drafts,
    issueKey: "SUPPORT-gh-reflect-1",
    notificationId: "n-gh-reflect-1",
  });

  const result = await reflectApprovedAnswerToGitHub({
    draftId: seeded.draft.draftId,
    actor: "user:carol",
    draftRepository: drafts,
    inquiryRepository: inquiries,
    reflectionRepository: reflections,
    github,
  });
  assert.equal(result.kind, "reflected");
  if (result.kind !== "reflected") {
    return;
  }
  assert.equal(result.reflection.target, "github");
  assert.equal(result.reflection.status, "succeeded");
  assert.equal(result.reflection.externalCommentId, "gh-comment-1");
  assert.equal(github.calls.length, 1);
  assert.equal(github.calls[0]?.issueNumber, 42);
  assert.equal(github.calls[0]?.repository, "NPCdotcom/Alterock");
});

test("AC2 not approved / not found / not linked", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const reflections = new InMemoryAnswerReflectionRepository();
  const github = new RecordingGitHubReflector();

  const missing = await reflectApprovedAnswerToGitHub({
    draftId: "00000000-0000-4000-8000-000000000099",
    actor: "user:carol",
    draftRepository: drafts,
    inquiryRepository: inquiries,
    reflectionRepository: reflections,
    github,
  });
  assert.equal(missing.kind, "not_found");

  const noLink = await seedApprovedWithLink({
    inquiries,
    drafts,
    issueKey: "SUPPORT-gh-reflect-2",
    notificationId: "n-gh-reflect-2",
    link: false,
  });
  const notLinked = await reflectApprovedAnswerToGitHub({
    draftId: noLink.draft.draftId,
    actor: "user:carol",
    draftRepository: drafts,
    inquiryRepository: inquiries,
    reflectionRepository: reflections,
    github,
  });
  assert.equal(notLinked.kind, "not_linked");

  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-gh-reflect-2b",
      eventType: "issue.created",
      notificationId: "n-gh-reflect-2b",
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository: inquiries,
  });
  assert.equal(accepted.kind, "accepted");
  const fetchJobId = [...inquiries.jobs.values()].find(
    (job) => job.type === "fetch-canonical-issue" && job.state === "queued",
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
  const notApproved = await reflectApprovedAnswerToGitHub({
    draftId: generated.draft.draftId,
    actor: "user:carol",
    draftRepository: drafts,
    inquiryRepository: inquiries,
    reflectionRepository: reflections,
    github,
  });
  assert.equal(notApproved.kind, "not_approved");
});

test("AC3 re-reflect is already_reflected without extra side effect", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const reflections = new InMemoryAnswerReflectionRepository();
  const github = new RecordingGitHubReflector();
  const seeded = await seedApprovedWithLink({
    inquiries,
    drafts,
    issueKey: "SUPPORT-gh-reflect-3",
    notificationId: "n-gh-reflect-3",
  });

  const first = await reflectApprovedAnswerToGitHub({
    draftId: seeded.draft.draftId,
    actor: "user:carol",
    draftRepository: drafts,
    inquiryRepository: inquiries,
    reflectionRepository: reflections,
    github,
  });
  assert.equal(first.kind, "reflected");
  const second = await reflectApprovedAnswerToGitHub({
    draftId: seeded.draft.draftId,
    actor: "user:carol",
    draftRepository: drafts,
    inquiryRepository: inquiries,
    reflectionRepository: reflections,
    github,
  });
  assert.equal(second.kind, "already_reflected");
  assert.equal(github.calls.length, 1);
});

test("AC4 failure keeps approved draft and retry can succeed", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const reflections = new InMemoryAnswerReflectionRepository();
  const github = new RecordingGitHubReflector();
  const seeded = await seedApprovedWithLink({
    inquiries,
    drafts,
    issueKey: "SUPPORT-gh-reflect-4",
    notificationId: "n-gh-reflect-4",
  });

  github.nextError = new GitHubReflectionError("transient");
  const failed = await reflectApprovedAnswerToGitHub({
    draftId: seeded.draft.draftId,
    actor: "user:carol",
    draftRepository: drafts,
    inquiryRepository: inquiries,
    reflectionRepository: reflections,
    github,
  });
  assert.equal(failed.kind, "failed");
  if (failed.kind !== "failed") {
    return;
  }
  assert.equal(failed.reflection.status, "failed");
  const draft = await drafts.getDraft(seeded.draft.draftId);
  assert.equal(draft?.status, "approved");

  github.nextCommentId = "gh-comment-retry";
  const retried = await reflectApprovedAnswerToGitHub({
    draftId: seeded.draft.draftId,
    actor: "user:carol",
    draftRepository: drafts,
    inquiryRepository: inquiries,
    reflectionRepository: reflections,
    github,
  });
  assert.equal(retried.kind, "reflected");
  if (retried.kind !== "reflected") {
    return;
  }
  assert.equal(retried.reflection.status, "succeeded");
  assert.equal(retried.reflection.externalCommentId, "gh-comment-retry");
  assert.equal(retried.reflection.attemptCount, 2);
});

test("AC5 reflection body includes fact inference missing sections", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const reflections = new InMemoryAnswerReflectionRepository();
  const github = new RecordingGitHubReflector();
  const seeded = await seedApprovedWithLink({
    inquiries,
    drafts,
    issueKey: "SUPPORT-gh-reflect-5",
    notificationId: "n-gh-reflect-5",
  });

  const result = await reflectApprovedAnswerToGitHub({
    draftId: seeded.draft.draftId,
    actor: "user:carol",
    draftRepository: drafts,
    inquiryRepository: inquiries,
    reflectionRepository: reflections,
    github,
  });
  assert.equal(result.kind, "reflected");
  if (result.kind !== "reflected") {
    return;
  }
  assert.match(result.reflection.body, /## fact/);
  assert.match(result.reflection.body, /## inference/);
  assert.match(result.reflection.body, /## missing/);
});
