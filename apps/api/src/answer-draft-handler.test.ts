import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptSourceEvent,
  confirmInquiryLabels,
  InMemoryAnswerDraftRepository,
  InMemoryIntakeRepository,
  InMemoryKnowledgeDocumentRepository,
  indexKnowledgeDocument,
  MockLabelAssigner,
  processClassifyInquiry,
  processFetchCanonicalIssue,
  type BacklogIssueReader,
  type CanonicalIssue,
  type IntakeRuntimeConfig,
  InMemoryKnowledgeGenerationRepository,
} from "@alterock/domain";
import {
  handleDecideAnswerDraftReview,
  handleEditAnswerDraft,
  handleGenerateAnswerDraft,
  handleGetLatestAnswerDraft,
  handleSubmitAnswerDraft,
} from "./answer-draft-handler.js";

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

async function seedConfirmed(
  inquiries: InMemoryIntakeRepository,
  issueKey: string,
  notificationId: string,
) {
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
  const confirmed = await confirmInquiryLabels({
    inquiryId: fetched.inquiry.inquiryId,
    actor: "user:alice",
    repository: inquiries,
  });
  assert.equal(confirmed.kind, "confirmed");
  return fetched.inquiry.inquiryId;
}

function deps(input: {
  inquiries: InMemoryIntakeRepository;
  documents?: InMemoryKnowledgeDocumentRepository;
  generations?: InMemoryKnowledgeGenerationRepository;
  drafts?: InMemoryAnswerDraftRepository;
}) {
  return {
    inquiries: input.inquiries,
    documents: input.documents ?? new InMemoryKnowledgeDocumentRepository(),
    generations: input.generations ?? new InMemoryKnowledgeGenerationRepository(),
    drafts: input.drafts ?? new InMemoryAnswerDraftRepository(),
    now: "2026-12-10T03:00:00.000Z",
  };
}

test("AC1 POST generate returns draft for confirmed; 409/404 otherwise", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const inquiryId = await seedConfirmed(
    inquiries,
    "SUPPORT-draft-api-1",
    "n-draft-api-1",
  );
  await indexKnowledgeDocument({
    tenantId: "alterbooth",
    homeId: "_company",
    title: "Auth playbook",
    body: "Reset password",
    labelKeys: ["area.auth", "topic.defect"],
    source: { type: "wiki", externalId: "auth-playbook-api" },
    repository: documents,
    generationRepository: generations,
  });

  const generated = await handleGenerateAnswerDraft(
    inquiryId,
    { actor: "user:alice" },
    deps({ inquiries, documents, generations, drafts }),
  );
  assert.equal(generated.status, 200);
  if (generated.status !== 200) {
    return;
  }
  assert.equal(generated.body.status, "generated");
  assert.equal(generated.body.draft.status, "draft");
  assert.ok(generated.body.draft.segments.length > 0);

  const missing = await handleGenerateAnswerDraft(
    "00000000-0000-4000-8000-000000000099",
    { actor: "user:alice" },
    deps({ inquiries, documents, drafts }),
  );
  assert.equal(missing.status, 404);

  const acceptedOnly = new InMemoryIntakeRepository();
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-draft-api-nc",
      eventType: "issue.created",
      notificationId: "n-draft-api-nc",
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository: acceptedOnly,
  });
  assert.equal(accepted.kind, "accepted");
  const fetchJobId = [...acceptedOnly.jobs.values()].find(
    (job) => job.type === "fetch-canonical-issue",
  )?.jobId;
  assert.ok(fetchJobId);
  const fetched = await processFetchCanonicalIssue({
    jobId: fetchJobId,
    workerId: "fetch-worker",
    repository: acceptedOnly,
    backlog: new MockBacklogReader(),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    return;
  }
  const notConfirmed = await handleGenerateAnswerDraft(
    fetched.inquiry.inquiryId,
    { actor: "user:alice" },
    deps({ inquiries: acceptedOnly, documents, drafts }),
  );
  assert.equal(notConfirmed.status, 409);
});

test("AC2 GET latest returns draft or 404", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const inquiryId = await seedConfirmed(
    inquiries,
    "SUPPORT-draft-api-2",
    "n-draft-api-2",
  );
  const empty = await handleGetLatestAnswerDraft(
    inquiryId,
    deps({ inquiries, documents, generations, drafts }),
  );
  assert.equal(empty.status, 404);

  await handleGenerateAnswerDraft(
    inquiryId,
    { actor: "user:alice" },
    deps({ inquiries, documents, generations, drafts }),
  );
  const latest = await handleGetLatestAnswerDraft(
    inquiryId,
    deps({ inquiries, documents, generations, drafts }),
  );
  assert.equal(latest.status, 200);
  if (latest.status !== 200) {
    return;
  }
  assert.equal(latest.body.inquiryId, inquiryId);
});

test("AC3 PATCH edit editable only in draft|rejected", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const inquiryId = await seedConfirmed(
    inquiries,
    "SUPPORT-draft-api-3",
    "n-draft-api-3",
  );
  const generated = await handleGenerateAnswerDraft(
    inquiryId,
    { actor: "user:alice" },
    deps({ inquiries, drafts }),
  );
  assert.equal(generated.status, 200);
  if (generated.status !== 200) {
    return;
  }

  const edited = await handleEditAnswerDraft(
    generated.body.draft.draftId,
    { actor: "user:alice", title: "Edited title" },
    deps({ inquiries, drafts }),
  );
  assert.equal(edited.status, 200);
  if (edited.status !== 200) {
    return;
  }
  assert.equal(edited.body.draft.title, "Edited title");

  await handleSubmitAnswerDraft(
    generated.body.draft.draftId,
    { actor: "user:alice" },
    deps({ inquiries, drafts }),
  );
  const blocked = await handleEditAnswerDraft(
    generated.body.draft.draftId,
    { actor: "user:alice", title: "nope" },
    deps({ inquiries, drafts }),
  );
  assert.equal(blocked.status, 409);
});

test("AC4 submit and review approve/reject with already_*", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const inquiryId = await seedConfirmed(
    inquiries,
    "SUPPORT-draft-api-4",
    "n-draft-api-4",
  );
  const generated = await handleGenerateAnswerDraft(
    inquiryId,
    { actor: "user:alice" },
    deps({ inquiries, drafts }),
  );
  assert.equal(generated.status, 200);
  if (generated.status !== 200) {
    return;
  }
  const draftId = generated.body.draft.draftId;

  const submitted = await handleSubmitAnswerDraft(
    draftId,
    { actor: "user:alice" },
    deps({ inquiries, drafts }),
  );
  assert.equal(submitted.status, 200);
  if (submitted.status !== 200) {
    return;
  }
  assert.equal(submitted.body.status, "submitted");
  assert.equal(submitted.body.draft.status, "in_review");

  const againSubmit = await handleSubmitAnswerDraft(
    draftId,
    { actor: "user:alice" },
    deps({ inquiries, drafts }),
  );
  assert.equal(againSubmit.status, 200);
  if (againSubmit.status !== 200) {
    return;
  }
  assert.equal(againSubmit.body.status, "already_submitted");

  const approved = await handleDecideAnswerDraftReview(
    draftId,
    { actor: "user:bob", decision: "approve", note: "lgtm" },
    deps({ inquiries, drafts }),
  );
  assert.equal(approved.status, 200);
  if (approved.status !== 200) {
    return;
  }
  assert.equal(approved.body.status, "approved");
  assert.equal(approved.body.draft.decidedBy, "user:bob");

  const againApprove = await handleDecideAnswerDraftReview(
    draftId,
    { actor: "user:bob", decision: "approve" },
    deps({ inquiries, drafts }),
  );
  assert.equal(againApprove.status, 200);
  if (againApprove.status !== 200) {
    return;
  }
  assert.equal(againApprove.body.status, "already_approved");

  const rejectInquiryId = await seedConfirmed(
    inquiries,
    "SUPPORT-draft-api-4b",
    "n-draft-api-4b",
  );
  const forReject = await handleGenerateAnswerDraft(
    rejectInquiryId,
    { actor: "user:alice" },
    deps({ inquiries, drafts }),
  );
  assert.equal(forReject.status, 200);
  if (forReject.status !== 200) {
    return;
  }
  await handleSubmitAnswerDraft(
    forReject.body.draft.draftId,
    { actor: "user:alice" },
    deps({ inquiries, drafts }),
  );
  const rejected = await handleDecideAnswerDraftReview(
    forReject.body.draft.draftId,
    { actor: "user:carol", decision: "reject", note: "needs facts" },
    deps({ inquiries, drafts }),
  );
  assert.equal(rejected.status, 200);
  if (rejected.status !== 200) {
    return;
  }
  assert.equal(rejected.body.status, "rejected");
  assert.equal(rejected.body.draft.status, "rejected");
});

test("AC5 invalid actor is 400", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const inquiryId = await seedConfirmed(
    inquiries,
    "SUPPORT-draft-api-5",
    "n-draft-api-5",
  );
  const badGenerate = await handleGenerateAnswerDraft(
    inquiryId,
    { actor: "" },
    deps({ inquiries, drafts }),
  );
  assert.equal(badGenerate.status, 400);

  const generated = await handleGenerateAnswerDraft(
    inquiryId,
    { actor: "user:alice" },
    deps({ inquiries, drafts }),
  );
  assert.equal(generated.status, 200);
  if (generated.status !== 200) {
    return;
  }
  const badEdit = await handleEditAnswerDraft(
    generated.body.draft.draftId,
    { actor: "" },
    deps({ inquiries, drafts }),
  );
  assert.equal(badEdit.status, 400);
  const badReview = await handleDecideAnswerDraftReview(
    generated.body.draft.draftId,
    { actor: "user:bob", decision: "maybe" },
    deps({ inquiries, drafts }),
  );
  assert.equal(badReview.status, 400);
});
