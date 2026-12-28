import assert from "node:assert/strict";
import test from "node:test";
import { ReviewReasonSchema } from "@alterock/contracts";
import {
  ANSWER_LESSONS,
  acceptSourceEvent,
  confirmInquiryLabels,
  InMemoryAnswerDraftRepository,
  InMemoryAnswerReflectionRepository,
  InMemoryIntakeRepository,
  InMemoryKnowledgeDocumentRepository,
  indexKnowledgeDocument,
  MockLabelAssigner,
  processClassifyInquiry,
  processFetchCanonicalIssue,
  REVIEW_REASONS,
  type BacklogIssueReader,
  type CanonicalIssue,
  type IntakeRuntimeConfig,
  InMemoryKnowledgeGenerationRepository,
  InMemoryTaxonomyRepository,
  searchDocumentsForInquiry,
} from "@alterock/domain";
import {
  handleDecideAnswerDraftReview,
  handleEditAnswerDraft,
  handleGenerateAnswerDraft,
  handleGetLatestAnswerDraft,
  handlePromoteApprovedAnswerToKnowledge,
  handleAddReviewComment,
  handleEditAnswerDraft as editDraft,
  handleListDraftHistory,
  handleListReviewComments,
  handleReopenAnswerDraft,
  handleSubmitAnswerDraft,
  requiredRoleForReview,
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

test("AC3 PATCH edit editable until approved", async () => {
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
  const inReview = await handleEditAnswerDraft(
    generated.body.draft.draftId,
    { actor: "user:alice", title: "Fixed in review" },
    deps({ inquiries, drafts }),
  );
  assert.equal(inReview.status, 200);
  await handleDecideAnswerDraftReview(
    generated.body.draft.draftId,
    { actor: "user:bob", decision: "approve" },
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
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const inquiryId = await seedConfirmed(
    inquiries,
    "SUPPORT-draft-api-4",
    "n-draft-api-4",
  );
  const generated = await handleGenerateAnswerDraft(
    inquiryId,
    { actor: "user:alice" },
    deps({ inquiries, drafts, documents, generations }),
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
    deps({ inquiries, drafts, documents, generations }),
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
    deps({ inquiries, drafts, documents, generations }),
  );
  assert.equal(againApprove.status, 200);
  if (againApprove.status !== 200) {
    return;
  }
  assert.equal(againApprove.body.status, "already_approved");
  assert.equal([...documents.documents.values()].length >= 1, true);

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
    deps({ inquiries, drafts, documents, generations }),
  );
  assert.equal(rejected.status, 200);
  if (rejected.status !== 200) {
    return;
  }
  assert.equal(rejected.body.status, "rejected");
  assert.equal(rejected.body.draft.status, "rejected");
  const rejectedPromote = await handlePromoteApprovedAnswerToKnowledge(
    forReject.body.draft.draftId,
    deps({ inquiries, drafts, documents, generations }),
  );
  assert.equal(rejectedPromote.status, 409);
});

test("AC6 approve promotes Q&A; explicit promote is idempotent; later search hits", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const taxonomy = new InMemoryTaxonomyRepository();
  const inquiryId = await seedConfirmed(
    inquiries,
    "SUPPORT-draft-api-6",
    "n-draft-api-6",
  );
  const generated = await handleGenerateAnswerDraft(
    inquiryId,
    { actor: "user:alice" },
    deps({ inquiries, drafts, documents, generations }),
  );
  assert.equal(generated.status, 200);
  if (generated.status !== 200) {
    return;
  }
  await handleSubmitAnswerDraft(
    generated.body.draft.draftId,
    { actor: "user:alice" },
    deps({ inquiries, drafts, documents, generations }),
  );
  const approved = await handleDecideAnswerDraftReview(
    generated.body.draft.draftId,
    { actor: "user:bob", decision: "approve" },
    { ...deps({ inquiries, drafts, documents, generations }), taxonomy },
  );
  assert.equal(approved.status, 200);
  assert.equal([...documents.documents.values()].length, 1);
  const promotedDoc = [...documents.documents.values()][0]!;
  assert.equal(promotedDoc.source.externalId, inquiryId);

  const again = await handlePromoteApprovedAnswerToKnowledge(
    generated.body.draft.draftId,
    { ...deps({ inquiries, drafts, documents, generations }), taxonomy },
  );
  assert.equal(again.status, 200);
  if (again.status !== 200) {
    return;
  }
  assert.equal(again.body.status, "updated");
  assert.equal(again.body.document.documentId, promotedDoc.documentId);

  const laterId = await seedConfirmed(
    inquiries,
    "SUPPORT-draft-api-6b",
    "n-draft-api-6b",
  );
  const laterSearch = await searchDocumentsForInquiry({
    inquiryId: laterId,
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
  });
  assert.ok(!("kind" in laterSearch));
  if ("kind" in laterSearch) {
    return;
  }
  assert.ok(
    laterSearch.hits.some(
      (hit) => hit.document.documentId === promotedDoc.documentId,
    ),
  );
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

test("approval succeeds with a warning when saving to knowledge fails", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const inquiryId = await seedConfirmed(
    inquiries,
    "SUPPORT-draft-api-7",
    "n-draft-api-7",
  );
  const all = deps({ inquiries, drafts, documents, generations });
  const generated = await handleGenerateAnswerDraft(
    inquiryId,
    { actor: "user:alice" },
    all,
  );
  assert.equal(generated.status, 200);
  if (generated.status !== 200) {
    return;
  }
  const { draftId } = generated.body.draft;
  await handleSubmitAnswerDraft(draftId, { actor: "user:alice" }, all);
  documents.upsertDocument = async () => {
    throw new Error("db down");
  };
  const approved = await handleDecideAnswerDraftReview(
    draftId,
    { actor: "user:bob", decision: "approve" },
    all,
  );
  assert.equal(approved.status, 200);
  if (approved.status !== 200) {
    return;
  }
  assert.equal(approved.body.status, "approved");
  assert.equal(approved.body.draft.status, "approved");
  assert.equal(approved.body.knowledge?.status, "failed");
});

test("approve requires approver; reject requires agent", () => {
  assert.equal(
    requiredRoleForReview({ actor: "user:a", decision: "approve" }),
    "approver",
  );
  assert.equal(
    requiredRoleForReview({ actor: "user:a", decision: "reject" }),
    "agent",
  );
});

async function submittedDraft(issueKey: string) {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const reflections = new InMemoryAnswerReflectionRepository();
  const inquiryId = await seedConfirmed(inquiries, issueKey, `n-${issueKey}`);
  const all = {
    ...deps({ inquiries, drafts, documents, generations }),
    reflections,
    now: undefined,
  };
  const generated = await handleGenerateAnswerDraft(
    inquiryId,
    { actor: "user:alice" },
    all,
  );
  assert.equal(generated.status, 200);
  if (generated.status !== 200) {
    throw new Error("generate failed");
  }
  const { draftId } = generated.body.draft;
  await handleSubmitAnswerDraft(draftId, { actor: "user:alice" }, all);
  return { all, draftId, inquiryId, documents, drafts, reflections };
}

test("undo returns the answer to review, removes its knowledge, and is limited to the decider", async () => {
  const { all, draftId, documents } = await submittedDraft("SUPPORT-undo-1");
  await handleDecideAnswerDraftReview(
    draftId,
    { actor: "user:bob", decision: "approve" },
    all,
  );
  assert.equal(documents.documents.size, 1);

  const other = await handleReopenAnswerDraft(draftId, { actor: "user:eve" }, all);
  assert.equal(other.status, 403);
  assert.equal(documents.documents.size, 1);

  const undone = await handleReopenAnswerDraft(draftId, { actor: "user:bob" }, all);
  assert.equal(undone.status, 200);
  assert.equal(undone.status === 200 && undone.body.draft.status, "in_review");
  assert.equal(undone.status === 200 && undone.body.draft.decidedBy, undefined);
  assert.equal(documents.documents.size, 0);
});

test("undo is refused once a reply to the customer has started", async () => {
  const { all, draftId, inquiryId, drafts, reflections } =
    await submittedDraft("SUPPORT-undo-2");
  await handleDecideAnswerDraftReview(
    draftId,
    { actor: "user:bob", decision: "approve" },
    all,
  );
  await reflections.createReflection({
    reflectionId: "r1",
    naturalKey: "k1",
    draftId,
    inquiryId,
    tenantId: "alterbooth",
    target: "backlog",
    status: "failed",
    body: "x",
    actor: "user:bob",
    attemptCount: 1,
    createdAt: "2026-12-25T00:00:00.000Z",
    updatedAt: "2026-12-25T00:00:00.000Z",
  });
  const undone = await handleReopenAnswerDraft(draftId, { actor: "user:bob" }, all);
  assert.equal(undone.status, 409);
  assert.equal((await drafts.getDraft(draftId))?.status, "approved");
});

test("editing keeps the answer in review, and approving an outdated version is refused", async () => {
  const { all, draftId, drafts } = await submittedDraft("SUPPORT-edit-1");
  const seen = (await drafts.getDraft(draftId))!;
  const edited = await editDraft(
    draftId,
    { actor: "user:alice", title: "New title", expectedUpdatedAt: seen.updatedAt },
    { ...all, now: "2030-01-01T00:00:00.000Z" },
  );
  assert.equal(edited.status, 200);
  assert.equal(edited.status === 200 && edited.body.draft.status, "in_review");

  const stale = await handleDecideAnswerDraftReview(
    draftId,
    { actor: "user:bob", decision: "approve", expectedUpdatedAt: seen.updatedAt },
    all,
  );
  assert.equal(stale.status, 409);
  assert.equal((await drafts.getDraft(draftId))?.status, "in_review");
});

test("comments keep the verdict and are not posted twice on resend", async () => {
  const { all, draftId, inquiryId } = await submittedDraft("SUPPORT-comment-1");
  const request = {
    actor: "user:carol",
    commentId: "6f1c5894-8295-431c-a1bf-2266ade4805d",
    body: "条件を確認したい",
    verdict: "needs_fix",
  };
  assert.equal((await handleAddReviewComment(draftId, request, all)).status, 200);
  assert.equal((await handleAddReviewComment(draftId, request, all)).status, 200);
  assert.equal(
    (await handleAddReviewComment(draftId, { actor: "user:carol", body: " " }, all))
      .status,
    400,
  );
  const listed = await handleListReviewComments(inquiryId, all);
  assert.equal(listed.status, 200);
  if (listed.status === 200) {
    assert.equal(listed.body.comments.length, 1);
    assert.equal(listed.body.comments[0]?.verdict, "needs_fix");
  }
});

test("history shows the decision with its reason; unknown reasons are refused", async () => {
  const { all, draftId, inquiryId } = await submittedDraft("SUPPORT-history-1");
  const decide = (reason: string) =>
    handleDecideAnswerDraftReview(
      draftId,
      { actor: "user:bob", decision: "reject", reason },
      all,
    );
  assert.equal((await decide("because of ACME")).status, 400);
  assert.equal((await decide("off_question")).status, 200);
  const listed = await handleListDraftHistory(inquiryId, all);
  assert.ok(listed.status === 200);
  assert.deepEqual(
    listed.body.records.map(({ kind, draft }) => [kind, draft.decisionReason]),
    [
      ["generated", undefined],
      ["decided", "off_question"],
    ],
  );
});

test("the API takes exactly the reasons the domain knows", () => {
  assert.deepEqual(ReviewReasonSchema.options, [...REVIEW_REASONS]);
});

test("the lessons in use reach the AI, and the draft shows which were used", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const inquiryId = await seedConfirmed(inquiries, "SUPPORT-90", "n-90");
  const seen: unknown[] = [];
  const result = await handleGenerateAnswerDraft(
    inquiryId,
    { actor: "user:alice" },
    {
      drafts: new InMemoryAnswerDraftRepository(),
      inquiries,
      documents: new InMemoryKnowledgeDocumentRepository(),
      generations: new InMemoryKnowledgeGenerationRepository(),
      lessonsOf: async () => ANSWER_LESSONS.slice(0, 1),
      composer: {
        mode: "azure_openai",
        compose: async ({ lessons }) => {
          seen.push(lessons);
          return {
            segments: [
              {
                segmentId: "s1",
                kind: "inference",
                text: "x",
                citationDocumentIds: [],
              },
            ],
            composerMode: "azure_openai",
            lessonIds: ["answer-first"],
          };
        },
      },
    },
  );
  assert.deepEqual(seen, [ANSWER_LESSONS.slice(0, 1)]);
  assert.ok("draft" in result.body);
  assert.deepEqual(result.body.draft.lessonIds, ["answer-first"]);
});
