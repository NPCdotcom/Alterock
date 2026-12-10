import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptSourceEvent,
  confirmInquiryLabels,
  decideAnswerDraftReview,
  generateAnswerDraft,
  InMemoryAnswerDraftRepository,
  InMemoryAnswerReflectionRepository,
  InMemoryIntakeRepository,
  InMemoryKnowledgeDocumentRepository,
  indexKnowledgeDocument,
  MockLabelAssigner,
  processClassifyInquiry,
  processFetchCanonicalIssue,
  submitAnswerDraft,
  type BacklogAnswerReflector,
  type BacklogIssueReader,
  type CanonicalIssue,
  type IntakeRuntimeConfig,
  InMemoryKnowledgeGenerationRepository,
} from "@alterock/domain";
import {
  handleGetLatestAnswerReflection,
  handleReflectAnswerDraft,
} from "./answer-reflection-handler.js";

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

class OkReflector implements BacklogAnswerReflector {
  async reflectAnswer(): Promise<{ externalCommentId: string }> {
    return { externalCommentId: "api-comment-1" };
  }
}

class FailReflector implements BacklogAnswerReflector {
  async reflectAnswer(): Promise<{ externalCommentId: string }> {
    throw new Error("backlog down");
  }
}

async function seedApprovedDraft(
  inquiries: InMemoryIntakeRepository,
  drafts: InMemoryAnswerDraftRepository,
  issueKey: string,
  notificationId: string,
) {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey,
      eventType: "issue.created",
      notificationId,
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
    throw new Error("expected succeeded");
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
    title: "Auth playbook",
    body: "Reset password",
    labelKeys: ["area.auth", "topic.defect"],
    source: { type: "wiki", externalId: `auth-${issueKey}` },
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
    throw new Error("expected generated");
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
  if (approved.kind !== "approved") {
    throw new Error("expected approved");
  }
  return approved.draft;
}

function deps(input: {
  inquiries: InMemoryIntakeRepository;
  drafts: InMemoryAnswerDraftRepository;
  reflections?: InMemoryAnswerReflectionRepository;
  backlog?: BacklogAnswerReflector;
}) {
  return {
    inquiries: input.inquiries,
    drafts: input.drafts,
    reflections: input.reflections ?? new InMemoryAnswerReflectionRepository(),
    backlog: input.backlog ?? new OkReflector(),
    now: "2026-12-10T04:00:00.000Z",
  };
}

test("AC1 POST reflect returns reflected for approved; 409/404 otherwise", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const reflections = new InMemoryAnswerReflectionRepository();
  const draft = await seedApprovedDraft(
    inquiries,
    drafts,
    "SUPPORT-reflect-api-1",
    "n-reflect-api-1",
  );

  const reflected = await handleReflectAnswerDraft(
    draft.draftId,
    { actor: "user:carol" },
    deps({ inquiries, drafts, reflections }),
  );
  assert.equal(reflected.status, 200);
  if (reflected.status !== 200) {
    return;
  }
  assert.equal(reflected.body.status, "reflected");
  assert.equal(reflected.body.reflection.status, "succeeded");

  const missing = await handleReflectAnswerDraft(
    "00000000-0000-4000-8000-000000000099",
    { actor: "user:carol" },
    deps({ inquiries, drafts, reflections }),
  );
  assert.equal(missing.status, 404);

  const inquiries2 = new InMemoryIntakeRepository();
  const drafts2 = new InMemoryAnswerDraftRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-reflect-api-1b",
      eventType: "issue.created",
      notificationId: "n-reflect-api-1b",
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository: inquiries2,
  });
  assert.equal(accepted.kind, "accepted");
  const fetchJobId = [...inquiries2.jobs.values()].find(
    (job) => job.type === "fetch-canonical-issue",
  )?.jobId;
  assert.ok(fetchJobId);
  const fetched = await processFetchCanonicalIssue({
    jobId: fetchJobId,
    workerId: "fetch-worker",
    repository: inquiries2,
    backlog: new MockBacklogReader(),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    return;
  }
  const outbox = inquiries2.outbox.find(
    (item) => item.aggregateId === fetched.inquiry.inquiryId,
  )!;
  await processClassifyInquiry({
    message: {
      outboxId: outbox.outboxId,
      eventType: "InquiryAccepted.v1",
      schemaVersion: "InquiryAcceptedQueue.v1",
      inquiryId: fetched.inquiry.inquiryId,
    },
    repository: inquiries2,
    assigner: new MockLabelAssigner(),
  });
  await confirmInquiryLabels({
    inquiryId: fetched.inquiry.inquiryId,
    actor: "user:alice",
    repository: inquiries2,
  });
  const unapproved = await generateAnswerDraft({
    inquiryId: fetched.inquiry.inquiryId,
    actor: "user:alice",
    inquiryRepository: inquiries2,
    documentRepository: documents,
    generationRepository: generations,
    draftRepository: drafts2,
  });
  assert.equal(unapproved.kind, "generated");
  if (unapproved.kind !== "generated") {
    return;
  }
  const conflict = await handleReflectAnswerDraft(
    unapproved.draft.draftId,
    { actor: "user:carol" },
    deps({ inquiries: inquiries2, drafts: drafts2 }),
  );
  assert.equal(conflict.status, 409);
});

test("AC2 POST re-reflect returns already_reflected", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const reflections = new InMemoryAnswerReflectionRepository();
  const draft = await seedApprovedDraft(
    inquiries,
    drafts,
    "SUPPORT-reflect-api-2",
    "n-reflect-api-2",
  );
  const first = await handleReflectAnswerDraft(
    draft.draftId,
    { actor: "user:carol" },
    deps({ inquiries, drafts, reflections }),
  );
  assert.equal(first.status, 200);
  const second = await handleReflectAnswerDraft(
    draft.draftId,
    { actor: "user:carol" },
    deps({ inquiries, drafts, reflections }),
  );
  assert.equal(second.status, 200);
  if (second.status !== 200) {
    return;
  }
  assert.equal(second.body.status, "already_reflected");
});

test("AC3 connector failure returns 502 with failed reflection", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const reflections = new InMemoryAnswerReflectionRepository();
  const draft = await seedApprovedDraft(
    inquiries,
    drafts,
    "SUPPORT-reflect-api-3",
    "n-reflect-api-3",
  );
  const failed = await handleReflectAnswerDraft(
    draft.draftId,
    { actor: "user:carol" },
    deps({
      inquiries,
      drafts,
      reflections,
      backlog: new FailReflector(),
    }),
  );
  assert.equal(failed.status, 502);
  if (failed.status !== 502) {
    return;
  }
  assert.equal("status" in failed.body && failed.body.status, "failed");
  if (!("reflection" in failed.body)) {
    return;
  }
  assert.equal(failed.body.reflection.status, "failed");
});

test("AC4 GET reflection returns latest or 404", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const reflections = new InMemoryAnswerReflectionRepository();
  const draft = await seedApprovedDraft(
    inquiries,
    drafts,
    "SUPPORT-reflect-api-4",
    "n-reflect-api-4",
  );
  const empty = await handleGetLatestAnswerReflection(
    draft.draftId,
    deps({ inquiries, drafts, reflections }),
  );
  assert.equal(empty.status, 404);

  await handleReflectAnswerDraft(
    draft.draftId,
    { actor: "user:carol" },
    deps({ inquiries, drafts, reflections }),
  );
  const latest = await handleGetLatestAnswerReflection(
    draft.draftId,
    deps({ inquiries, drafts, reflections }),
  );
  assert.equal(latest.status, 200);
  if (latest.status !== 200) {
    return;
  }
  assert.equal(latest.body.draftId, draft.draftId);
  assert.equal(latest.body.status, "succeeded");
});

test("AC5 invalid actor is 400", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const draft = await seedApprovedDraft(
    inquiries,
    drafts,
    "SUPPORT-reflect-api-5",
    "n-reflect-api-5",
  );
  const bad = await handleReflectAnswerDraft(
    draft.draftId,
    { actor: "" },
    deps({ inquiries, drafts }),
  );
  assert.equal(bad.status, 400);
});
