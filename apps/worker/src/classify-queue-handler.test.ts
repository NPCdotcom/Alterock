import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptSourceEvent,
  CatalogLabelAssigner,
  InMemoryIntakeRepository,
  InMemoryTaxonomyRepository,
  processFetchCanonicalIssue,
  type BacklogIssueReader,
  type CanonicalIssue,
  type IntakeRuntimeConfig,
} from "@alterock/domain";
import { handleClassifyQueueMessage } from "./classify-queue-handler.js";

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
      title: "請求 invoice の不具合",
      body: "billing error",
      createdAt: "2026-12-01T00:00:00.000Z",
      createdBy: "user-1",
      sourceUrl: `https://alterbooth.backlog.com/view/${input.issueKey}`,
    };
  }
}

test("AC5 worker handler classifies via CatalogLabelAssigner", async () => {
  const repository = new InMemoryIntakeRepository();
  const taxonomy = new InMemoryTaxonomyRepository();
  const assigner = new CatalogLabelAssigner(taxonomy);

  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-55",
      eventType: "issue.created",
      notificationId: "n-classify-worker",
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
  );
  assert.ok(outbox);

  const result = await handleClassifyQueueMessage(
    {
      outboxId: outbox.outboxId,
      eventType: "InquiryAccepted.v1",
      schemaVersion: "InquiryAcceptedQueue.v1",
      inquiryId: fetched.inquiry.inquiryId,
    },
    { repository, assigner, taxonomy },
  );

  assert.equal(result.kind, "classified");
  if (result.kind === "classified") {
    assert.equal(result.inquiry.classificationStatus, "classified");
    assert.ok(result.inquiry.labels.some((label) => label.labelKey === "area.billing"));
    assert.ok(result.inquiry.labels.some((label) => label.labelKey === "topic.defect"));
  }

  const catalog = await taxonomy.getActiveCatalog({
    tenantId: "alterbooth",
    homeId: "_company",
  });
  assert.ok(catalog);
  assert.ok(catalog.labels.length >= 4);
});
