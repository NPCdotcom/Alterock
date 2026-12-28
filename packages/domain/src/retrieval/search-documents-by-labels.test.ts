import assert from "node:assert/strict";
import test from "node:test";
import { acceptSourceEvent } from "../intake/accept-source-event.js";
import { confirmInquiryLabels } from "../classify/confirm-inquiry-labels.js";
import { MockLabelAssigner } from "../classify/assign-labels.js";
import { processClassifyInquiry } from "../classify/process-classify-inquiry.js";
import { processFetchCanonicalIssue } from "../intake/fetch-canonical-issue.js";
import { InMemoryIntakeRepository } from "../intake/in-memory-repository.js";
import { InMemoryKnowledgeGenerationRepository } from "../knowledge/in-memory-knowledge-generation-repository.js";
import type {
  BacklogIssueReader,
  CanonicalIssue,
  IntakeRuntimeConfig,
} from "../intake/types.js";
import { indexKnowledgeDocument } from "./index-knowledge-document.js";
import { InMemoryKnowledgeDocumentRepository } from "./in-memory-document-repository.js";
import {
  searchDocumentsByLabels,
  searchDocumentsForInquiry,
} from "./search-documents-by-labels.js";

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

test("AC1 index is idempotent on natural key", async () => {
  const repository = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const first = await indexKnowledgeDocument({
    tenantId: "alterbooth",
    homeId: "_company",
    title: "Auth FAQ",
    body: "How to reset password",
    labelKeys: ["area.auth"],
    source: { type: "wiki", externalId: "faq-auth", url: "https://example/faq-auth" },
    repository,
    generationRepository: generations,
    now: "2026-12-10T00:00:00.000Z",
  });
  assert.equal(first.kind, "created");
  const second = await indexKnowledgeDocument({
    tenantId: "alterbooth",
    homeId: "_company",
    title: "Auth FAQ v2",
    body: "Updated reset steps",
    labelKeys: ["area.auth", "topic.general"],
    source: { type: "wiki", externalId: "faq-auth", url: "https://example/faq-auth" },
    repository,
    generationRepository: generations,
    now: "2026-12-10T01:00:00.000Z",
  });
  assert.equal(second.kind, "updated");
  if (second.kind !== "updated") {
    return;
  }
  assert.equal(second.document.title, "Auth FAQ v2");
  assert.equal(repository.documents.size, 1);
});

test("AC2/AC3 search returns scored hits with criteria citation shareBasis", async () => {
  const repository = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  await indexKnowledgeDocument({
    tenantId: "alterbooth",
    homeId: "_company",
    title: "Auth FAQ",
    body: "password reset guide",
    labelKeys: ["area.auth", "topic.defect"],
    source: { type: "wiki", externalId: "faq-auth" },
    repository,
    generationRepository: generations,
  });
  await indexKnowledgeDocument({
    tenantId: "alterbooth",
    homeId: "_company",
    title: "Billing FAQ",
    body: "invoice help",
    labelKeys: ["area.billing"],
    source: { type: "wiki", externalId: "faq-billing" },
    repository,
    generationRepository: generations,
  });

  const result = await searchDocumentsByLabels({
    tenantId: "alterbooth",
    labelKeys: ["area.auth", "topic.defect"],
    homeId: "_company",
    repository,
    generationRepository: generations,
  });
  assert.ok(!("kind" in result));
  if ("kind" in result) {
    return;
  }
  assert.equal(result.criteria.mode, "label_any");
  assert.ok(result.criteria.generationId);
  assert.deepEqual(result.criteria.labelKeys, ["area.auth", "topic.defect"]);
  assert.equal(result.hits.length, 1);
  assert.equal(result.hits[0]?.document.title, "Auth FAQ");
  assert.equal(result.hits[0]?.score, 1);
  assert.equal(result.hits[0]?.citation.documentId, result.hits[0]?.document.documentId);
  assert.ok(result.hits[0]?.citation.excerpt.includes("password"));
  assert.equal(result.hits[0]?.shareBasis.reason, "company_share_default");
});

test("AC4 other tenant documents are not returned", async () => {
  const repository = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  await indexKnowledgeDocument({
    tenantId: "other-co",
    homeId: "_company",
    title: "Secret",
    body: "nope",
    labelKeys: ["area.auth"],
    source: { type: "wiki", externalId: "secret" },
    repository,
    generationRepository: generations,
  });
  const result = await searchDocumentsByLabels({
    tenantId: "alterbooth",
    labelKeys: ["area.auth"],
    repository,
    generationRepository: generations,
  });
  assert.ok(!("kind" in result));
  if ("kind" in result) {
    return;
  }
  assert.equal(result.hits.length, 0);
});

test("AC5 search from confirmed inquiry labels", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();

  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-ret-1",
      eventType: "issue.created",
      notificationId: "n-ret-1",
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
  const outbox = inquiries.outbox.find(
    (item) => item.aggregateId === fetched.inquiry.inquiryId,
  )!;
  const classified = await processClassifyInquiry({
    message: {
      outboxId: outbox.outboxId,
      eventType: "InquiryAccepted.v1",
      schemaVersion: "InquiryAcceptedQueue.v1",
      inquiryId: fetched.inquiry.inquiryId,
    },
    repository: inquiries,
    assigner: new MockLabelAssigner(),
  });
  assert.equal(classified.kind, "classified");
  if (classified.kind !== "classified") {
    return;
  }
  const confirmed = await confirmInquiryLabels({
    inquiryId: fetched.inquiry.inquiryId,
    actor: "user:alice",
    repository: inquiries,
  });
  assert.equal(confirmed.kind, "confirmed");

  await indexKnowledgeDocument({
    tenantId: "alterbooth",
    homeId: "_company",
    title: "Auth playbook",
    body: "fix login failures",
    labelKeys: ["area.auth", "topic.defect"],
    source: { type: "wiki", externalId: "auth-playbook" },
    repository: documents,
    generationRepository: generations,
  });

  const result = await searchDocumentsForInquiry({
    inquiryId: fetched.inquiry.inquiryId,
    inquiryRepository: inquiries,
    documentRepository: documents,
    generationRepository: generations,
  });
  assert.ok(!("kind" in result));
  if ("kind" in result) {
    return;
  }
  assert.ok(result.hits.some((hit) => hit.document.title === "Auth playbook"));
});

test("over the limit, the question decides which documents stay; the titles do not", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const add = (title: string, body: string, labelKeys = ["area.auth"]) =>
    indexKnowledgeDocument({
      tenantId: "alterbooth",
      homeId: "product-a",
      title,
      body,
      labelKeys,
      source: { type: "wiki", externalId: title },
      repository: documents,
      generationRepository: generations,
    });
  for (let n = 0; n < 24; n += 1) {
    await add(`資料${String(n).padStart(2, "0")}`, "勤怠の締め日と振込日を説明する。");
  }
  await add("領収書の再発行", "紛失した領収書は経理窓口で再発行する。");
  const search = (queryText?: string, labelKeys = ["area.auth"]) =>
    searchDocumentsByLabels({
      tenantId: "alterbooth",
      homeId: "product-a",
      labelKeys,
      queryText,
      repository: documents,
      generationRepository: generations,
    }).then((result) => {
      assert.ok(!("kind" in result));
      return result.hits.map(({ document }) => document.title);
    });

  const byTitle = await search();
  assert.equal(byTitle.length, 20);
  assert.ok(!byTitle.includes("領収書の再発行"));
  const byQuestion = await search("領収書を紛失しました。再発行できますか");
  assert.equal(byQuestion.length, 20);
  assert.equal(byQuestion[0], "領収書の再発行");
  // Without a shared word, the order is the one of the titles.
  assert.deepEqual(await search("hello"), byTitle);

  // More matching labels still come first, however close the others are.
  await add("二つのラベル", "関係のない内容。", ["area.auth", "topic.defect"]);
  const both = await search("領収書の再発行", ["area.auth", "topic.defect"]);
  assert.deepEqual(both.slice(0, 2), ["二つのラベル", "領収書の再発行"]);
});

test("within the limit, the question changes nothing", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  for (const title of ["あ", "い", "領収書の再発行"]) {
    await indexKnowledgeDocument({
      tenantId: "alterbooth",
      homeId: "product-a",
      title,
      body: title,
      labelKeys: ["area.auth"],
      source: { type: "wiki", externalId: title },
      repository: documents,
      generationRepository: generations,
    });
  }
  const search = (queryText?: string) =>
    searchDocumentsByLabels({
      tenantId: "alterbooth",
      homeId: "product-a",
      labelKeys: ["area.auth"],
      queryText,
      repository: documents,
      generationRepository: generations,
    });
  assert.deepEqual(await search("領収書の再発行"), await search());
});
