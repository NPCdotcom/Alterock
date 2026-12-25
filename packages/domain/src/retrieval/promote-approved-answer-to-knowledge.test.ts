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
import { generateAnswerDraft } from "../draft/generate-answer-draft.js";
import { InMemoryAnswerDraftRepository } from "../draft/in-memory-draft-repository.js";
import {
  decideAnswerDraftReview,
  submitAnswerDraft,
} from "../draft/review-answer-draft.js";
import { InMemoryKnowledgeGenerationRepository } from "../knowledge/in-memory-knowledge-generation-repository.js";
import { InMemoryTaxonomyRepository } from "../taxonomy/in-memory-taxonomy-repository.js";
import { InMemoryKnowledgeDocumentRepository } from "./in-memory-document-repository.js";
import { promoteApprovedAnswerToKnowledge } from "./promote-approved-answer-to-knowledge.js";
import { createKnowledgeGenerationSuccessor } from "../knowledge/switch-knowledge-generation.js";
import { ensureKnowledgeGeneration } from "../knowledge/ensure-knowledge-generation.js";
import { mergeTaxonomyLabels } from "../taxonomy/edit-taxonomy.js";
import { indexKnowledgeDocument } from "./index-knowledge-document.js";
import {
  evidenceTextForHit,
  searchDocumentsForInquiry,
} from "./search-documents-by-labels.js";

const config: IntakeRuntimeConfig = {
  tenantId: "debug",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Sikuttar",
  },
  allowlist: [
    { spaceKey: "NPC", projectKey: "SIKUTTAR", productIds: ["sikuttar"] },
  ],
};

class MapBacklogReader implements BacklogIssueReader {
  constructor(private readonly issues: Map<string, CanonicalIssue>) {}
  async fetchCanonicalIssue(input: {
    tenantId: string;
    spaceKey: string;
    projectKey: string;
    issueKey: string;
  }): Promise<CanonicalIssue> {
    const issue = this.issues.get(input.issueKey);
    if (!issue) {
      throw new Error(`missing issue ${input.issueKey}`);
    }
    return issue;
  }
}

async function seedConfirmedInquiry(input: {
  inquiries: InMemoryIntakeRepository;
  issues: Map<string, CanonicalIssue>;
  issueKey: string;
  title: string;
  body: string;
}): Promise<string> {
  input.issues.set(input.issueKey, {
    tenantId: "debug",
    spaceKey: "NPC",
    projectKey: "SIKUTTAR",
    issueKey: input.issueKey,
    title: input.title,
    body: input.body,
    createdAt: "2026-12-01T00:00:00.000Z",
    createdBy: "user-1",
    sourceUrl: `https://example.backlog.com/view/${input.issueKey}`,
  });
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "debug",
      spaceKey: "NPC",
      projectKey: "SIKUTTAR",
      issueKey: input.issueKey,
      eventType: "issue.created",
      notificationId: `n-${input.issueKey}`,
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository: input.inquiries,
  });
  assert.equal(accepted.kind, "accepted");
  const fetchJobId = [...input.inquiries.jobs.values()].find(
    (job) =>
      job.type === "fetch-canonical-issue" &&
      job.state === "queued",
  )?.jobId;
  assert.ok(fetchJobId);
  const fetched = await processFetchCanonicalIssue({
    jobId: fetchJobId,
    workerId: `fetch-${input.issueKey}`,
    repository: input.inquiries,
    backlog: new MapBacklogReader(input.issues),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    throw new Error("fetch failed");
  }
  const outbox = input.inquiries.outbox.find(
    (item) => item.aggregateId === fetched.inquiry.inquiryId,
  );
  assert.ok(outbox);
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
  return fetched.inquiry.inquiryId;
}

async function approveDraft(input: {
  inquiryId: string;
  inquiries: InMemoryIntakeRepository;
  documents: InMemoryKnowledgeDocumentRepository;
  generations: InMemoryKnowledgeGenerationRepository;
  drafts: InMemoryAnswerDraftRepository;
}): Promise<string> {
  const generated = await generateAnswerDraft({
    inquiryId: input.inquiryId,
    actor: "user:alice",
    inquiryRepository: input.inquiries,
    documentRepository: input.documents,
    generationRepository: input.generations,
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
  return generated.draft.draftId;
}

test("AC1 approve path promotes Q&A into labeled knowledge", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const taxonomy = new InMemoryTaxonomyRepository();
  const issues = new Map<string, CanonicalIssue>();
  const inquiryId = await seedConfirmedInquiry({
    inquiries,
    issues,
    issueKey: "SIKUTTAR-learn-1",
    title: "Login fails",
    body: "auth password error",
  });
  const draftId = await approveDraft({
    inquiryId,
    inquiries,
    documents,
    generations,
    drafts,
  });
  const promoted = await promoteApprovedAnswerToKnowledge({
    draftId,
    draftRepository: drafts,
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });
  assert.equal(promoted.kind, "promoted");
  if (promoted.kind !== "promoted") {
    return;
  }
  assert.equal(promoted.document.homeId, "sikuttar");
  assert.equal(promoted.document.source.type, "backlog");
  assert.equal(promoted.document.source.externalId, inquiryId);
  assert.ok(promoted.document.labelKeys.includes("area.auth"));
  assert.match(promoted.document.body, /Login fails/);
});

test("AC2 re-promote updates the same document", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const taxonomy = new InMemoryTaxonomyRepository();
  const issues = new Map<string, CanonicalIssue>();
  const inquiryId = await seedConfirmedInquiry({
    inquiries,
    issues,
    issueKey: "SIKUTTAR-learn-2",
    title: "Billing question",
    body: "invoice payment",
  });
  const draftId = await approveDraft({
    inquiryId,
    inquiries,
    documents,
    generations,
    drafts,
  });
  const first = await promoteApprovedAnswerToKnowledge({
    draftId,
    draftRepository: drafts,
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });
  const second = await promoteApprovedAnswerToKnowledge({
    draftId,
    draftRepository: drafts,
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });
  assert.equal(first.kind, "promoted");
  assert.equal(second.kind, "promoted");
  if (first.kind !== "promoted" || second.kind !== "promoted") {
    return;
  }
  assert.equal(second.outcome, "updated");
  assert.equal(second.document.documentId, first.document.documentId);
});

test("AC3 reject does not promote", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const issues = new Map<string, CanonicalIssue>();
  const inquiryId = await seedConfirmedInquiry({
    inquiries,
    issues,
    issueKey: "SIKUTTAR-learn-3",
    title: "General ask",
    body: "hello",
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
  await submitAnswerDraft({
    draftId: generated.draft.draftId,
    actor: "user:alice",
    draftRepository: drafts,
  });
  await decideAnswerDraftReview({
    draftId: generated.draft.draftId,
    actor: "user:bob",
    decision: "reject",
    draftRepository: drafts,
  });
  const promoted = await promoteApprovedAnswerToKnowledge({
    draftId: generated.draft.draftId,
    draftRepository: drafts,
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
  });
  assert.equal(promoted.kind, "not_approved");
});

test("AC4/AC5 later inquiry finds promoted Q&A; self search excludes it", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const taxonomy = new InMemoryTaxonomyRepository();
  const issues = new Map<string, CanonicalIssue>();
  const firstId = await seedConfirmedInquiry({
    inquiries,
    issues,
    issueKey: "SIKUTTAR-learn-4a",
    title: "API webhook timeout",
    body: "endpoint webhook error",
  });
  const draftId = await approveDraft({
    inquiryId: firstId,
    inquiries,
    documents,
    generations,
    drafts,
  });
  const promoted = await promoteApprovedAnswerToKnowledge({
    draftId,
    draftRepository: drafts,
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });
  assert.equal(promoted.kind, "promoted");
  if (promoted.kind !== "promoted") {
    return;
  }

  const selfSearch = await searchDocumentsForInquiry({
    inquiryId: firstId,
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
  });
  assert.ok(!("kind" in selfSearch));
  if ("kind" in selfSearch) {
    return;
  }
  assert.equal(
    selfSearch.hits.some(
      (hit) => hit.document.documentId === promoted.document.documentId,
    ),
    false,
  );

  const laterId = await seedConfirmedInquiry({
    inquiries,
    issues,
    issueKey: "SIKUTTAR-learn-4b",
    title: "Another webhook API issue",
    body: "endpoint timeout",
  });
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
      (hit) => hit.document.documentId === promoted.document.documentId,
    ),
  );

  const laterDraft = await generateAnswerDraft({
    inquiryId: laterId,
    actor: "user:alice",
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
    draftRepository: drafts,
  });
  assert.equal(laterDraft.kind, "generated");
  if (laterDraft.kind !== "generated") {
    return;
  }
  const cited = laterDraft.draft.segments.some((segment) =>
    segment.citationDocumentIds.includes(promoted.document.documentId),
  );
  assert.equal(cited, true);
});

test("promoted answer is visible in the excerpt, reaches a prepared draft generation, and survives a label merge", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const drafts = new InMemoryAnswerDraftRepository();
  const taxonomy = new InMemoryTaxonomyRepository();
  const issues = new Map<string, CanonicalIssue>();
  const home = { tenantId: "debug", homeId: "sikuttar" };
  const seed = (issueKey: string) =>
    seedConfirmedInquiry({
      inquiries,
      issues,
      issueKey,
      title: "Login fails",
      body: "auth password error ".repeat(20),
    });
  const firstId = await seed("SIKUTTAR-fix-1");
  const laterId = await seed("SIKUTTAR-fix-2");
  const draftId = await approveDraft({
    inquiryId: firstId,
    inquiries,
    documents,
    generations,
    drafts,
  });
  const approved = (await drafts.getDraft(draftId))!;
  await drafts.saveDraft({
    ...approved,
    segments: [{ ...approved.segments[0]!, kind: "fact", text: "ANSWER_MARKER" }],
  });

  await ensureKnowledgeGeneration({ home, repository: generations });
  const prepared = await createKnowledgeGenerationSuccessor({
    home,
    repository: generations,
  });
  assert.equal(prepared.kind, "created");
  // Labels confirmed before this merge still hold the old key.
  await mergeTaxonomyLabels({
    home,
    fromKey: "area.auth",
    intoKey: "area.api",
    repository: taxonomy,
  });
  const promoted = await promoteApprovedAnswerToKnowledge({
    draftId,
    draftRepository: drafts,
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });
  assert.equal(promoted.kind, "promoted");
  if (promoted.kind !== "promoted" || prepared.kind !== "created") {
    return;
  }
  assert.ok(promoted.document.labelKeys.includes("area.api"));
  assert.ok(!promoted.document.labelKeys.includes("area.auth"));

  for (const generationId of [
    promoted.document.generationId,
    prepared.generation.generationId,
  ]) {
    const found = await searchDocumentsForInquiry({
      inquiryId: laterId,
      generationId,
      inquiryRepository: inquiries,
      documentRepository: documents,
      generationRepository: generations,
      taxonomyRepository: taxonomy,
    });
    assert.ok(!("kind" in found));
    if ("kind" in found) {
      return;
    }
    assert.equal(found.hits.length, 1);
    assert.ok(found.hits[0]!.matchedLabels.includes("area.api"));
    assert.match(found.hits[0]!.citation.excerpt, /ANSWER_MARKER/);
    assert.match(evidenceTextForHit(found.hits[0]!), /ANSWER_MARKER/);
  }

  // The inquiry's own document must not use up the limit.
  await indexKnowledgeDocument({
    ...home,
    title: "zzz other",
    body: "x",
    labelKeys: promoted.document.labelKeys,
    source: { type: "manual", externalId: "other" },
    repository: documents,
    generationRepository: generations,
  });
  const own = await searchDocumentsForInquiry({
    inquiryId: firstId,
    limit: 1,
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });
  assert.ok(!("kind" in own));
  if (!("kind" in own)) {
    assert.deepEqual(own.hits.map((hit) => hit.document.title), ["zzz other"]);
  }
});
