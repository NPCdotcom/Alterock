import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptSourceEvent,
  CatalogLabelAssigner,
  InMemoryAnswerDraftRepository,
  InMemoryIntakeRepository,
  InMemoryTaxonomyRepository,
  processFetchCanonicalIssue,
  type BacklogIssueReader,
  type CanonicalIssue,
  type IntakeRuntimeConfig,
} from "@alterock/domain";
import { handleReclassifyQueueMessage } from "./reclassify-queue-handler.js";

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
      createdAt: "2026-12-19T00:00:00.000Z",
      createdBy: "user-1",
      sourceUrl: `https://alterbooth.backlog.com/view/${input.issueKey}`,
    };
  }
}

test("AC3 worker handler processes ReclassifyInquiryQueue.v1", async () => {
  const repository = new InMemoryIntakeRepository();
  const taxonomy = new InMemoryTaxonomyRepository();
  const assigner = new CatalogLabelAssigner(taxonomy);

  await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-reclassify-w1",
      eventType: "issue.created",
      notificationId: "n-reclassify-w1",
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository,
  });
  const fetchJobId = [...repository.jobs.values()].find(
    (job) => job.type === "fetch-canonical-issue",
  )?.jobId;
  assert.ok(fetchJobId);
  const fetched = await processFetchCanonicalIssue({
    jobId: fetchJobId,
    workerId: "worker-1",
    repository,
    backlog: new MockBacklogReader(),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    return;
  }

  const res = await handleReclassifyQueueMessage(
    {
      schemaVersion: "ReclassifyInquiryQueue.v1",
      inquiryId: fetched.inquiry.inquiryId,
    },
    { repository, assigner, taxonomy, drafts: new InMemoryAnswerDraftRepository() },
  );
  assert.equal(res.kind, "reclassified");
  if (res.kind !== "reclassified") {
    return;
  }
  assert.equal(res.inquiry.labelConfirmationStatus, "proposed");
  assert.ok(res.inquiry.labels.some((l) => l.labelKey === "area.auth"));
});
