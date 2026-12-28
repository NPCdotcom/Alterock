import { InMemoryKnowledgeGenerationRepository } from "../knowledge/in-memory-knowledge-generation-repository.js";
import assert from "node:assert/strict";
import test from "node:test";
import { MockLabelAssigner } from "../classify/assign-labels.js";
import { confirmInquiryLabels } from "../classify/confirm-inquiry-labels.js";
import { processClassifyInquiry } from "../classify/process-classify-inquiry.js";
import { acceptSourceEvent } from "../intake/accept-source-event.js";
import { processFetchCanonicalIssue } from "../intake/fetch-canonical-issue.js";
import { InMemoryIntakeRepository } from "../intake/in-memory-repository.js";
import type {
  BacklogIssueReader,
  CanonicalIssue,
  IntakeRuntimeConfig,
} from "../intake/types.js";
import { indexKnowledgeDocument } from "../retrieval/index-knowledge-document.js";
import { InMemoryKnowledgeDocumentRepository } from "../retrieval/in-memory-document-repository.js";
import { editAnswerDraft } from "./edit-answer-draft.js";
import { addReviewComment } from "./add-review-comment.js";
import { generateAnswerDraft } from "./generate-answer-draft.js";
import { InMemoryAnswerDraftRepository } from "./in-memory-draft-repository.js";
import {
  decideAnswerDraftReview,
  submitAnswerDraft,
} from "./review-answer-draft.js";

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

async function seedConfirmedInquiryForIssue(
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
    (job) =>
      job.type === "fetch-canonical-issue" && job.state === "queued",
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

async function seedConfirmedInquiry(inquiries: InMemoryIntakeRepository) {
  return seedConfirmedInquiryForIssue(
    inquiries,
    "SUPPORT-draft-1",
    "n-draft-1",
  );
}

test("AC1 generate draft with fact inference missing kinds", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const inquiryId = await seedConfirmedInquiry(inquiries);

  await indexKnowledgeDocument({
    tenantId: "alterbooth",
    homeId: "_company",
    title: "Auth playbook",
    body: "Reset password then retry login",
    labelKeys: ["area.auth", "topic.defect"],
    source: { type: "wiki", externalId: "auth-playbook" },
    repository: documents,
    generationRepository: generations,
  });

  const result = await generateAnswerDraft({
    inquiryId,
    actor: "user:alice",
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
    draftRepository: drafts,
  });
  assert.equal(result.kind, "generated");
  if (result.kind !== "generated") {
    return;
  }
  assert.equal(result.draft.status, "draft");
  assert.ok(result.draft.segments.some((s) => s.kind === "fact"));
  assert.ok(result.draft.segments.some((s) => s.kind === "inference"));
  assert.ok(result.draft.segments.every((s) => s.text.length > 0));

  const emptyDocs = new InMemoryKnowledgeDocumentRepository();
  const emptyDrafts = new InMemoryAnswerDraftRepository();
  const withoutHits = await generateAnswerDraft({
    inquiryId,
    actor: "user:alice",
    inquiryRepository: inquiries,
    documentRepository: emptyDocs,
    generationRepository: generations,
    draftRepository: emptyDrafts,
  });
  assert.equal(withoutHits.kind, "generated");
  if (withoutHits.kind !== "generated") {
    return;
  }
  assert.ok(withoutHits.draft.segments.some((s) => s.kind === "inference"));
  assert.ok(withoutHits.draft.segments.some((s) => s.kind === "missing"));
});

test("making the answer again passes the previous reply and the comments", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const inquiryId = await seedConfirmedInquiry(inquiries);
  const revisions: unknown[] = [];
  const generate = () =>
    generateAnswerDraft({
      inquiryId,
      actor: "user:alice",
      inquiryRepository: inquiries,
      documentRepository: new InMemoryKnowledgeDocumentRepository(),
      generationRepository: new InMemoryKnowledgeGenerationRepository(),
      draftRepository: drafts,
      composer: {
        mode: "mock",
        async compose(input) {
          revisions.push(input.revision);
          return {
            segments: [
              { segmentId: "s", kind: "missing", text: "前の回答", citationDocumentIds: [] },
            ],
            composerMode: "mock",
          };
        },
      },
    });
  const first = await generate();
  assert.ok(first.kind === "generated");
  const comment = (body: string, commentId: string) =>
    addReviewComment({
      draftId: first.draft.draftId,
      actor: "user:bob",
      body,
      verdict: "needs_fix",
      commentId,
      draftRepository: drafts,
    });
  await comment("", "c0");
  await generate();
  await comment("手順を足してください", "c1");
  await generate();
  assert.deepEqual(revisions, [
    undefined,
    undefined,
    { previousReply: "前の回答", comments: ["手順を足してください"] },
  ]);
});

test("AC2 not confirmed / not found", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const missing = await generateAnswerDraft({
    inquiryId: "00000000-0000-4000-8000-000000000099",
    actor: "user:alice",
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
    draftRepository: drafts,
  });
  assert.equal(missing.kind, "not_found");

  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-draft-2",
      eventType: "issue.created",
      notificationId: "n-draft-2",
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
    return;
  }
  const notConfirmed = await generateAnswerDraft({
    inquiryId: fetched.inquiry.inquiryId,
    actor: "user:alice",
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
    draftRepository: drafts,
  });
  assert.equal(notConfirmed.kind, "not_confirmed");
});

test("AC3-AC5 edit submit approve reject boundaries", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const inquiryId = await seedConfirmedInquiry(inquiries);
  await indexKnowledgeDocument({
    tenantId: "alterbooth",
    homeId: "_company",
    title: "Auth playbook",
    body: "fix auth",
    labelKeys: ["area.auth", "topic.defect"],
    source: { type: "wiki", externalId: "auth-playbook-2" },
    repository: documents,
    generationRepository: generations,
  });

  const generated = await generateAnswerDraft({
    inquiryId,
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

  const edited = await editAnswerDraft({
    draftId: generated.draft.draftId,
    actor: "user:alice",
    title: "Edited reply",
    draftRepository: drafts,
  });
  assert.equal(edited.kind, "edited");
  if (edited.kind !== "edited") {
    return;
  }
  assert.equal(edited.draft.title, "Edited reply");
  assert.equal(edited.draft.status, "draft");

  const submitted = await submitAnswerDraft({
    draftId: generated.draft.draftId,
    actor: "user:alice",
    draftRepository: drafts,
  });
  assert.equal(submitted.kind, "submitted");
  if (submitted.kind !== "submitted") {
    return;
  }
  assert.equal(submitted.draft.status, "in_review");

  const reviewEdit = await editAnswerDraft({
    draftId: generated.draft.draftId,
    actor: "user:alice",
    title: "Fixed in review",
    draftRepository: drafts,
  });
  assert.equal(reviewEdit.kind, "edited");
  if (reviewEdit.kind !== "edited") {
    return;
  }
  assert.equal(reviewEdit.draft.status, "in_review");

  const approved = await decideAnswerDraftReview({
    draftId: generated.draft.draftId,
    actor: "user:bob",
    decision: "approve",
    note: "lgtm",
    draftRepository: drafts,
  });
  assert.equal(approved.kind, "approved");
  if (approved.kind !== "approved") {
    return;
  }
  assert.equal(approved.draft.status, "approved");
  assert.equal(approved.draft.decidedBy, "user:bob");

  const cannotEdit = await editAnswerDraft({
    draftId: generated.draft.draftId,
    actor: "user:alice",
    title: "nope",
    draftRepository: drafts,
  });
  assert.equal(cannotEdit.kind, "rejected");

  const again = await decideAnswerDraftReview({
    draftId: generated.draft.draftId,
    actor: "user:bob",
    decision: "approve",
    draftRepository: drafts,
  });
  assert.equal(again.kind, "already_approved");
  assert.notEqual(approved.draft.status, "draft");

  const rejectInquiryId = await seedConfirmedInquiryForIssue(
    inquiries,
    "SUPPORT-draft-reject",
    "n-draft-reject",
  );
  const forReject = await generateAnswerDraft({
    inquiryId: rejectInquiryId,
    actor: "user:alice",
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
    draftRepository: drafts,
  });
  assert.equal(forReject.kind, "generated");
  if (forReject.kind !== "generated") {
    return;
  }
  const submittedReject = await submitAnswerDraft({
    draftId: forReject.draft.draftId,
    actor: "user:alice",
    draftRepository: drafts,
  });
  assert.equal(submittedReject.kind, "submitted");
  const rejected = await decideAnswerDraftReview({
    draftId: forReject.draft.draftId,
    actor: "user:carol",
    decision: "reject",
    note: "needs more facts",
    draftRepository: drafts,
  });
  assert.equal(rejected.kind, "rejected");
  if (rejected.kind !== "rejected") {
    return;
  }
  assert.equal(rejected.draft.status, "rejected");
  assert.equal(rejected.draft.decidedBy, "user:carol");

  const reEdit = await editAnswerDraft({
    draftId: forReject.draft.draftId,
    actor: "user:alice",
    title: "Revised after reject",
    draftRepository: drafts,
  });
  assert.equal(reEdit.kind, "edited");
  if (reEdit.kind !== "edited") {
    return;
  }
  assert.equal(reEdit.draft.status, "draft");
});

async function draftSetup() {
  const inquiryRepository = new InMemoryIntakeRepository();
  const draftRepository = new InMemoryAnswerDraftRepository();
  const inquiryId = await seedConfirmedInquiry(inquiryRepository);
  let written = 0;
  let whileWriting: (() => Promise<unknown>) | undefined;
  const generate = () =>
    generateAnswerDraft({
      inquiryId,
      actor: "user:alice",
      inquiryRepository,
      documentRepository: new InMemoryKnowledgeDocumentRepository(),
      generationRepository: new InMemoryKnowledgeGenerationRepository(),
      draftRepository,
      composer: {
        mode: "azure_openai",
        async compose() {
          await whileWriting?.();
          written += 1;
          return {
            segments: [
              {
                segmentId: "s1",
                kind: "inference",
                text: `AI ${written}`,
                citationDocumentIds: [],
              },
            ],
            composerMode: "azure_openai",
            promptVersion: "p@1",
            modelDeployment: "m",
          };
        },
      },
    });
  const edit = (draftId: string, text: string) =>
    editAnswerDraft({
      draftId,
      actor: "user:bob",
      segments: [
        { segmentId: "s1", kind: "inference", text, citationDocumentIds: [] },
      ],
      draftRepository,
      now: new Date(Date.now() + 1000).toISOString(),
    });
  return {
    inquiryId,
    draftRepository,
    generate,
    edit,
    onWriting: (action: () => Promise<unknown>) => {
      whileWriting = action;
    },
  };
}

test("the AI text, the corrected text and the reason stay after later changes", async () => {
  const { inquiryId, draftRepository, generate, edit } = await draftSetup();
  const first = await generate();
  assert.ok(first.kind === "generated");
  const { draftId } = first.draft;
  await edit(draftId, "Bob");
  await submitAnswerDraft({ draftId, actor: "user:bob", draftRepository });
  await decideAnswerDraftReview({
    draftId,
    actor: "user:carol",
    decision: "reject",
    reason: "should_ask",
    draftRepository,
  });
  await edit(draftId, "Bob 2");
  assert.equal((await draftRepository.getDraft(draftId))?.decisionReason, undefined);
  await generate();

  const history = await draftRepository.listDraftHistory(inquiryId);
  assert.deepEqual(
    history.map(({ kind, draft }) => [
      kind,
      draft.segments[0]?.text,
      draft.decisionReason,
    ]),
    [
      ["generated", "AI 1", undefined],
      ["decided", "Bob", "should_ask"],
      ["replaced", "Bob 2", undefined],
      ["generated", "AI 2", undefined],
    ],
  );
  assert.equal(history[0]?.draft.promptVersion, "p@1");
  assert.equal(history[0]?.draft.modelDeployment, "m");
});

test("a change made while the AI writes is not overwritten", async () => {
  const { inquiryId, draftRepository, generate, edit, onWriting } =
    await draftSetup();
  const first = await generate();
  assert.ok(first.kind === "generated");
  const { draftId } = first.draft;
  onWriting(() => edit(draftId, "Bob"));
  assert.equal((await generate()).kind, "stale");
  assert.equal(
    (await draftRepository.getDraft(draftId))?.segments[0]?.text,
    "Bob",
  );
  assert.equal((await draftRepository.listDraftHistory(inquiryId)).length, 1);
});

test("a reason is kept only with a verdict that asks for a change", async () => {
  const { draftRepository, generate } = await draftSetup();
  const first = await generate();
  assert.ok(first.kind === "generated");
  const add = (verdict: "good" | "needs_fix") =>
    addReviewComment({
      draftId: first.draft.draftId,
      actor: "user:bob",
      verdict,
      reason: "wording",
      draftRepository,
    });
  const good = await add("good");
  const fix = await add("needs_fix");
  assert.ok(good.kind === "added" && fix.kind === "added");
  assert.equal(good.comment.reason, undefined);
  assert.equal(fix.comment.reason, "wording");
});
