import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptSourceEvent,
  InMemoryIntakeRepository,
  type IntakeRuntimeConfig,
} from "@alterock/domain";
import { MockBacklogIssueReader } from "@alterock/connectors";
import {
  handleFetchCanonicalIssueMessage,
  setFetchCanonicalIssueDeps,
} from "./fetch-canonical-issue-handler.js";

const config: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [{ spaceKey: "ALTER", projectKey: "SUPPORT", productIds: [] }],
};

test("worker handler processes fetch-canonical-issue message", async () => {
  const repository = new InMemoryIntakeRepository();
  const backlog = new MockBacklogIssueReader();
  backlog.seed({
    tenantId: "alterbooth",
    spaceKey: "ALTER",
    projectKey: "SUPPORT",
    issueKey: "SUPPORT-12",
    title: "from mock connector",
    body: "body",
    sourceUrl: "https://alter.backlog.com/view/SUPPORT-12",
    createdAt: null,
    createdBy: null,
  });

  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-12",
      eventType: "issue.created",
      notificationId: "n-worker-1",
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository,
  });
  assert.equal(accepted.kind, "accepted");
  const jobId = [...repository.jobs.values()][0]?.jobId;
  assert.ok(jobId);

  setFetchCanonicalIssueDeps({ repository, backlog });
  const result = await handleFetchCanonicalIssueMessage({
    jobId,
    workerId: "test-worker",
  });

  assert.equal(result.kind, "succeeded");
  if (result.kind === "succeeded") {
    assert.equal(result.inquiry.title, "from mock connector");
  }
});
