import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptSourceEvent,
  confirmInquiryLabels,
  InMemoryAnswerDraftRepository,
  InMemoryAuditRepository,
  InMemoryIntakeRepository,
  InMemoryKnowledgeDocumentRepository,
  InMemoryKnowledgeGenerationRepository,
  MockLabelAssigner,
  processClassifyInquiry,
  processFetchCanonicalIssue,
  searchDocumentsByLabels,
  type BacklogIssueReader,
  type CanonicalIssue,
  type IntakeRuntimeConfig,
} from "@alterock/domain";
import {
  handleDeleteRegisteredDocument,
  handleIndexKnowledgeDocument,
  handleListAnswerGaps,
  handleListRegisteredDocuments,
  handleRegisterReference,
  handleSearchByLabels,
  handleSearchForInquiry,
} from "./retrieval-handler.js";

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

function makeDeps(input?: {
  documents?: InMemoryKnowledgeDocumentRepository;
  generations?: InMemoryKnowledgeGenerationRepository;
  inquiries?: InMemoryIntakeRepository;
}) {
  return {
    documents: input?.documents ?? new InMemoryKnowledgeDocumentRepository(),
    generations: input?.generations ?? new InMemoryKnowledgeGenerationRepository(),
    inquiries: input?.inquiries,
    defaultTenantId: "alterbooth",
  };
}

test("AC1 POST documents indexes and updates", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const deps = makeDeps({ documents, generations });
  const created = await handleIndexKnowledgeDocument(
    {
      title: "Auth FAQ",
      body: "password",
      labelKeys: ["area.auth"],
      source: { type: "wiki", externalId: "faq-auth" },
    },
    deps,
  );
  assert.equal(created.status, 200);
  if (created.status !== 200) {
    return;
  }
  assert.equal(created.body.status, "created");
  assert.ok(created.body.document.generationId);

  const updated = await handleIndexKnowledgeDocument(
    {
      title: "Auth FAQ v2",
      body: "password reset",
      labelKeys: ["area.auth"],
      source: { type: "wiki", externalId: "faq-auth" },
    },
    deps,
  );
  assert.equal(updated.status, 200);
  if (updated.status !== 200) {
    return;
  }
  assert.equal(updated.body.status, "updated");
  assert.equal(
    updated.body.document.generationId,
    created.body.document.generationId,
  );

  const bad = await handleIndexKnowledgeDocument({ title: "x" }, deps);
  assert.equal(bad.status, 400);
});

test("AC2/AC4 POST search returns hits or 400", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const deps = makeDeps({ documents, generations });
  await handleIndexKnowledgeDocument(
    {
      title: "Auth FAQ",
      body: "password reset guide",
      labelKeys: ["area.auth", "topic.defect"],
      source: { type: "wiki", externalId: "faq-auth" },
    },
    deps,
  );

  const result = await handleSearchByLabels(
    { labelKeys: ["area.auth"] },
    deps,
  );
  assert.equal(result.status, 200);
  if (result.status !== 200) {
    return;
  }
  assert.equal(result.body.criteria.mode, "label_any");
  assert.ok(result.body.criteria.generationId);
  assert.equal(result.body.hits.length, 1);
  assert.ok(result.body.hits[0]?.citation.excerpt);
  assert.equal(result.body.hits[0]?.shareBasis.scope, "company");

  const bad = await handleSearchByLabels({ labelKeys: [] }, deps);
  assert.equal(bad.status, 400);
});

test("AC3 GET inquiry search status mapping", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const deps = makeDeps({ documents, generations, inquiries });

  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-ret-api-1",
      eventType: "issue.created",
      notificationId: "n-ret-api-1",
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

  const notConfirmed = await handleSearchForInquiry(
    fetched.inquiry.inquiryId,
    deps,
  );
  assert.equal(notConfirmed.status, 409);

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
  await confirmInquiryLabels({
    inquiryId: fetched.inquiry.inquiryId,
    actor: "user:alice",
    repository: inquiries,
  });

  await handleIndexKnowledgeDocument(
    {
      title: "Auth playbook",
      body: "fix login",
      labelKeys: ["area.auth", "topic.defect"],
      source: { type: "wiki", externalId: "auth-playbook-api" },
    },
    deps,
  );
  const ok = await handleSearchForInquiry(fetched.inquiry.inquiryId, deps);
  assert.equal(ok.status, 200);
  if (ok.status !== 200) {
    return;
  }
  assert.ok(ok.body.hits.length >= 1);

  const missing = await handleSearchForInquiry(
    "00000000-0000-0000-0000-000000000000",
    deps,
  );
  assert.equal(missing.status, 404);
});

test("registered documents are listed and deleted by id", async () => {
  const deps = { ...makeDeps(), audits: new InMemoryAuditRepository() };
  await handleIndexKnowledgeDocument(
    {
      title: "Old note",
      body: "text",
      labelKeys: ["topic.general"],
      source: { type: "manual", externalId: "old" },
    },
    deps,
  );
  const listed = await handleListRegisteredDocuments({}, deps);
  assert.ok(listed.status === 200);
  const [note] = listed.body.documents;
  assert.ok(note);
  assert.equal(note.body, "text");
  const remove = (id: string, body: unknown) =>
    handleDeleteRegisteredDocument(id, body, "approver-1", deps);

  assert.equal((await remove(note.documentId, null)).status, 400);
  assert.equal((await remove("not-an-id", { expectedUpdatedAt: "x" })).status, 404);
  assert.equal((await remove(note.documentId, { expectedUpdatedAt: "x" })).status, 409);

  const deleted = await remove(note.documentId, { expectedUpdatedAt: note.updatedAt });
  assert.ok(deleted.status === 200);
  assert.deepEqual(deleted.body.documents, []);
  assert.equal(
    (await remove(note.documentId, { expectedUpdatedAt: note.updatedAt })).status,
    404,
  );
});

test("a registered page is found for any label, and only when asked for", async () => {
  const deps = makeDeps();
  let text = "clone の手順";
  const register = (url: string) =>
    handleRegisterReference(
      { homeId: "sikuttar", url },
      {
        ...deps,
        sourceOf: async () => ({ repository: "NPCdotcom/Sikuttar", paths: ["docs/"] }),
        readReference: async (input) =>
          input.source?.repository === "NPCdotcom/Sikuttar" && input.url !== "https://bad.example/"
            ? { kind: "read", type: "web", url: input.url, title: "クローン", text }
            : { kind: "rejected", reason: "host_not_listed" },
      },
    );
  assert.equal((await register("https://docs.github.com/a")).status, 200);
  text = "新しい手順";
  const again = await register("https://docs.github.com/a");
  assert.ok(again.status === 200);
  assert.deepEqual(
    again.body.documents.map(({ body, labels, sourceType, url }) => ({ body, labels, sourceType, url })),
    [{ body: "新しい手順", labels: [], sourceType: "web", url: "https://docs.github.com/a" }],
  );
  const refused = await register("https://bad.example/");
  assert.ok(refused.status === 400 && refused.body.message === "host_not_listed");

  const search = (includeReferences?: boolean) =>
    searchDocumentsByLabels({
      tenantId: deps.defaultTenantId,
      homeId: "sikuttar",
      labelKeys: ["area.auth"],
      includeReferences,
      repository: deps.documents,
      generationRepository: deps.generations,
    });
  const [plain, withPages] = [await search(), await search(true)];
  assert.ok(!("kind" in plain) && plain.hits.length === 0);
  assert.ok(!("kind" in withPages));
  assert.deepEqual(withPages.hits.map((hit) => hit.matchedLabels), [[]]);
});

test("gaps list the questions whose latest answer says something is missing", async () => {
  const drafts = new InMemoryAnswerDraftRepository();
  const draft = (inquiryId: string, kind: "missing" | "fact") =>
    drafts.createDraft({
      draftId: `d-${inquiryId}`,
      inquiryId,
      tenantId: "alterbooth",
      status: "draft",
      title: "t",
      segments: [{ segmentId: "s", kind, text: "資料がない点", citationDocumentIds: [] }],
      searchCriteriaLabelKeys: [],
      createdBy: "a",
      updatedBy: "a",
      createdAt: "2026-12-28T00:00:00.000Z",
      updatedAt: "2026-12-28T00:00:00.000Z",
    });
  await draft("i1", "missing");
  await draft("i2", "fact");
  await draft("i3", "missing");
  const row = (inquiryId: string, productIds: string[]) => ({
    inquiryId, productIds, issueKey: inquiryId.toUpperCase(), title: "質問",
  });
  const inquiries = {
    listInquiries: async () => [row("i1", ["p"]), row("i2", ["p"]), row("i3", ["other"]), row("i4", ["p"])],
  } as unknown as InMemoryIntakeRepository;
  assert.deepEqual(
    await handleListAnswerGaps({ homeId: "p" }, { inquiries, drafts, defaultTenantId: "alterbooth" }),
    { gaps: [{ inquiryId: "i1", issueKey: "I1", title: "質問", missing: ["資料がない点"] }] },
  );
});
