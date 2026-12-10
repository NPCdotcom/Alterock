import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptSourceEvent,
  InMemoryIntakeRepository,
  processFetchCanonicalIssue,
  type IntakeRuntimeConfig,
} from "@alterock/domain";
import { MockBacklogIssueReader, MockGitHubIssueWriter } from "@alterock/connectors";
import { handleEnsureGitHubLinkMessage } from "./ensure-github-link-handler.js";

const config: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [{ spaceKey: "ALTER", projectKey: "SUPPORT", productIds: [] }],
};

test("worker handler processes ensure-github-link message", async () => {
  const repository = new InMemoryIntakeRepository();
  const backlog = new MockBacklogIssueReader();
  const github = new MockGitHubIssueWriter();

  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-12",
      eventType: "issue.created",
      notificationId: "n-gh-worker",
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
    backlog,
  });
  assert.equal(fetched.kind, "succeeded");

  const ensureJobId = [...repository.jobs.values()].find(
    (job) => job.type === "ensure-github-link",
  )?.jobId;
  assert.ok(ensureJobId);

  const result = await handleEnsureGitHubLinkMessage(
    { jobId: ensureJobId, workerId: "link-worker" },
    { repository, github },
  );
  assert.equal(result.kind, "succeeded");
  if (result.kind === "succeeded") {
    assert.equal(result.link.state, "linked");
    assert.ok(result.link.externalNumber);
  }
});
