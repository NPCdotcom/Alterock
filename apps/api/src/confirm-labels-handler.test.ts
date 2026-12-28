import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptSourceEvent,
  InMemoryAnswerDraftRepository,
  InMemoryIntakeRepository,
  InMemoryTaxonomyRepository,
  MockLabelAssigner,
  processClassifyInquiry,
  processFetchCanonicalIssue,
  type BacklogIssueReader,
  type CanonicalIssue,
  type IntakeRuntimeConfig,
} from "@alterock/domain";
import {
  handleConfirmInquiryLabels,
  handleGetInquiryLabels,
  handleReclassifyInquiry,
} from "./confirm-labels-handler.js";

const config: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [{ spaceKey: "ALTER", projectKey: "SUPPORT", productIds: [] }],
};

/** A home without a catalog, so labels fall back to their keys. */
const taxonomy = new InMemoryTaxonomyRepository();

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

async function seedProposed(repository: InMemoryIntakeRepository) {
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-api-1",
      eventType: "issue.created",
      notificationId: "n-api-confirm",
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository,
  });
  assert.equal(accepted.kind, "accepted");
  const fetchJobId = [...repository.jobs.values()].find(
    (job) => job.type === "fetch-canonical-issue",
  )?.jobId;
  assert.ok(fetchJobId);
  const fetched = await processFetchCanonicalIssue({
    jobId: fetchJobId,
    workerId: "fetch-worker",
    repository,
    backlog: new MockBacklogReader(),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    throw new Error("expected succeeded");
  }
  const outbox = repository.outbox.find(
    (item) => item.aggregateId === fetched.inquiry.inquiryId,
  )!;
  const classified = await processClassifyInquiry({
    message: {
      outboxId: outbox.outboxId,
      eventType: "InquiryAccepted.v1",
      schemaVersion: "InquiryAcceptedQueue.v1",
      inquiryId: fetched.inquiry.inquiryId,
    },
    repository,
    assigner: new MockLabelAssigner(),
  });
  assert.equal(classified.kind, "classified");
  if (classified.kind !== "classified") {
    throw new Error("expected classified");
  }
  return classified.inquiry;
}

test("AC1 GET returns labels and confirmation status", async () => {
  const repository = new InMemoryIntakeRepository();
  const inquiry = await seedProposed(repository);
  const result = await handleGetInquiryLabels(inquiry.inquiryId, { repository, taxonomy });
  assert.equal(result.status, 200);
  if (result.status !== 200) {
    return;
  }
  assert.equal(result.body.labelConfirmationStatus, "proposed");
  assert.ok(result.body.labels.length > 0);
  assert.equal(result.body.body, "auth error");

  const missing = await handleGetInquiryLabels(
    "00000000-0000-4000-8000-000000000099",
    { repository, taxonomy },
  );
  assert.equal(missing.status, 404);
});

test("AC2 POST confirm returns confirmed", async () => {
  const repository = new InMemoryIntakeRepository();
  const inquiry = await seedProposed(repository);
  const result = await handleConfirmInquiryLabels(
    inquiry.inquiryId,
    { actor: "user:alice" },
    { repository, taxonomy, now: "2026-12-10T02:00:00.000Z" },
  );
  assert.equal(result.status, 200);
  if (result.status !== 200) {
    return;
  }
  assert.equal(result.body.status, "confirmed");
  assert.equal(result.body.inquiry.labelConfirmationStatus, "confirmed");
});

test("AC3 POST missing actor is 400", async () => {
  const repository = new InMemoryIntakeRepository();
  const inquiry = await seedProposed(repository);
  const result = await handleConfirmInquiryLabels(
    inquiry.inquiryId,
    { actor: "" },
    { repository, taxonomy },
  );
  assert.equal(result.status, 400);
});

test("AC4 POST not_proposed is 409 and not_found is 404", async () => {
  const repository = new InMemoryIntakeRepository();
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-api-2",
      eventType: "issue.created",
      notificationId: "n-api-confirm-2",
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository,
  });
  assert.equal(accepted.kind, "accepted");
  const fetchJobId = [...repository.jobs.values()].find(
    (job) => job.type === "fetch-canonical-issue",
  )?.jobId;
  assert.ok(fetchJobId);
  const fetched = await processFetchCanonicalIssue({
    jobId: fetchJobId,
    workerId: "fetch-worker",
    repository,
    backlog: new MockBacklogReader(),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    return;
  }

  const conflict = await handleConfirmInquiryLabels(
    fetched.inquiry.inquiryId,
    { actor: "user:alice" },
    { repository, taxonomy },
  );
  assert.equal(conflict.status, 409);

  const missing = await handleConfirmInquiryLabels(
    "00000000-0000-4000-8000-000000000099",
    { actor: "user:alice" },
    { repository, taxonomy },
  );
  assert.equal(missing.status, 404);
});

test("AC5 POST reclassify returns 200 reclassified and 404 for unknown inquiry", async () => {
  const repository = new InMemoryIntakeRepository();
  const inquiry = await seedProposed(repository);
  const inquiryId = inquiry.inquiryId;
  await handleConfirmInquiryLabels(
    inquiryId,
    { actor: "user:alice" },
    { repository, taxonomy },
  );

  const ok = await handleReclassifyInquiry(inquiryId, {
    repository,
    taxonomy,
    drafts: new InMemoryAnswerDraftRepository(),
    assigner: new MockLabelAssigner(),
  });
  assert.equal(ok.status, 200);
  if (ok.status !== 200) {
    return;
  }
  assert.equal(ok.body.status, "reclassified");
  assert.equal(ok.body.previousState, "labels_confirmed");
  assert.equal(ok.body.inquiry.labelConfirmationStatus, "proposed");

  const missing = await handleReclassifyInquiry(
    "00000000-0000-4000-8000-000000000099",
    {
      repository,
      taxonomy,
      drafts: new InMemoryAnswerDraftRepository(),
      assigner: new MockLabelAssigner(),
    },
  );
  assert.equal(missing.status, 404);
});

test("labels carry the name people read, or the key when there is none", async () => {
  const repository = new InMemoryIntakeRepository();
  const inquiry = await seedProposed(repository);
  const [label] = inquiry.labels;
  assert.ok(label);
  const named = new InMemoryTaxonomyRepository();
  await named.createCatalog({
    home: { tenantId: "alterbooth", homeId: "_company" },
    labels: [
      { key: label.labelKey, displayName: "認証", aliases: [], matchHints: [] },
    ],
    now: "2026-12-10T00:00:00.000Z",
  });
  const nameWith = async (source: Pick<InMemoryTaxonomyRepository, "getActiveCatalog">) => {
    const result = await handleGetInquiryLabels(inquiry.inquiryId, {
      repository,
      taxonomy: source,
    });
    assert.ok(result.status === 200);
    return result.body.labels[0]?.displayName;
  };
  assert.equal(await nameWith(named), "認証");
  assert.equal(await nameWith(taxonomy), label.labelKey);
  assert.equal(
    await nameWith({
      getActiveCatalog: async () => {
        throw new Error("lookup failed");
      },
    }),
    label.labelKey,
  );

  // The screen sends the labels back with their names; only the key is stored.
  const confirmed = await handleConfirmInquiryLabels(
    inquiry.inquiryId,
    { actor: "user:alice", labels: [{ ...label, displayName: "認証" }] },
    { repository, taxonomy: named },
  );
  assert.ok(confirmed.status === 200);
  assert.equal(confirmed.body.inquiry.labels[0]?.displayName, "認証");
  const stored = await repository.getInquiry(inquiry.inquiryId);
  assert.ok(stored?.labels[0] && !("displayName" in stored.labels[0]));
});

test("a person can add a label the product uses, and no other", async () => {
  const repository = new InMemoryIntakeRepository();
  const inquiry = await seedProposed(repository);
  const [label] = inquiry.labels;
  assert.ok(label);
  const catalog = new InMemoryTaxonomyRepository();
  const { labels } = await catalog.createCatalog({
    home: { tenantId: "alterbooth", homeId: "_company" },
    labels: [
      { key: label.labelKey, displayName: "認証", aliases: [], matchHints: [] },
      { key: "area.billing", displayName: "請求", aliases: [], matchHints: [] },
      {
        key: "area.old",
        displayName: "古い",
        aliases: [],
        matchHints: [],
        status: "deprecated",
      },
    ],
    now: "2026-12-10T00:00:00.000Z",
  });
  const billing = labels.find(({ key }) => key === "area.billing")!;
  const deps = { repository, taxonomy: catalog };

  const shown = await handleGetInquiryLabels(inquiry.inquiryId, deps);
  assert.ok(shown.status === 200);
  const others = (shown.body.otherLabels ?? []).map(({ labelKey }) => labelKey);
  assert.ok(others.includes("area.billing"));
  assert.ok(!others.includes(label.labelKey) && !others.includes("area.old"));

  const confirm = (added: { labelId: string; labelKey: string }) =>
    handleConfirmInquiryLabels(
      inquiry.inquiryId,
      { actor: "user:alice", labels: [label, { ...added, confidence: 0.2 }] },
      deps,
    );
  for (const labelKey of ["area.old", "area.none"]) {
    assert.equal((await confirm({ labelId: "x", labelKey })).status, 409);
  }
  assert.equal(
    (await repository.getInquiry(inquiry.inquiryId))?.labelConfirmationStatus,
    "proposed",
  );

  const confirmed = await confirm({ labelId: "made-up", labelKey: "area.billing" });
  assert.ok(confirmed.status === 200);
  assert.equal(confirmed.body.revised, true);
  assert.equal(confirmed.body.inquiry.otherLabels, undefined);
  const stored = (await repository.getInquiry(inquiry.inquiryId))!.labels;
  assert.deepEqual(stored, [
    label,
    { labelId: billing.labelId, labelKey: "area.billing", confidence: 1 },
  ]);
  // A second click is answered as before.
  const again = await confirm({ labelId: "x", labelKey: "area.none" });
  assert.ok(again.status === 200);
  assert.equal(again.body.status, "already_confirmed");
});
