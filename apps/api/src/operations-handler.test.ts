import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptSourceEvent,
  InMemoryIntakeRepository,
  processFetchCanonicalIssue,
  type BacklogIssueReader,
  type CanonicalIssue,
  type IntakeRuntimeConfig,
} from "@alterock/domain";
import {
  handleCancelPoisonJob,
  handleListOperationsInquiries,
  handleRetryPoisonJob,
} from "./operations-handler.js";

const config: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [{ spaceKey: "ALTER", projectKey: "SUPPORT", productIds: ["prod-a"] }],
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
      title: "Ops title",
      body: "body",
      createdAt: "2026-12-01T00:00:00.000Z",
      createdBy: "user-1",
      sourceUrl: `https://alterbooth.backlog.com/view/${input.issueKey}`,
    };
  }
}

async function seedInquiry(repository: InMemoryIntakeRepository, issueKey: string) {
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey,
      eventType: "issue.created",
      notificationId: `n-${issueKey}`,
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository,
  });
  assert.equal(accepted.kind, "accepted");
  const fetchJobId = [...repository.jobs.values()].find(
    (job) =>
      job.type === "fetch-canonical-issue" &&
      (job.state === "queued" || job.state === "retry_wait"),
  )?.jobId;
  assert.ok(fetchJobId);
  const fetched = await processFetchCanonicalIssue({
    jobId: fetchJobId,
    workerId: `w-${issueKey}`,
    repository,
    backlog: new MockBacklogReader(),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    throw new Error("fetch failed");
  }
  return fetched.inquiry;
}

test("AC1 GET operations list and attention filter", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const inquiry = await seedInquiry(inquiries, "SUPPORT-ops-api-1");
  await seedInquiry(inquiries, "SUPPORT-ops-api-2");
  const ensure = [...inquiries.jobs.values()].find(
    (job) => job.inquiryId === inquiry.inquiryId && job.type === "ensure-github-link",
  );
  assert.ok(ensure);
  ensure.state = "poison";

  const deps = { inquiries, defaultTenantId: "alterbooth" };
  const all = await handleListOperationsInquiries(deps);
  assert.equal(all.status, 200);
  if (all.status !== 200) {
    return;
  }
  assert.ok(all.body.rows.length >= 2);

  const attention = await handleListOperationsInquiries(deps, {
    focus: "attention",
  });
  assert.equal(attention.status, 200);
  if (attention.status !== 200) {
    return;
  }
  assert.equal(attention.body.rows.length, 1);
  assert.equal(attention.body.rows[0]?.attention, "failed");
});

test("AC2 retry poison job via handler", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const inquiry = await seedInquiry(inquiries, "SUPPORT-ops-api-retry");
  const ensure = [...inquiries.jobs.values()].find(
    (job) => job.inquiryId === inquiry.inquiryId && job.type === "ensure-github-link",
  );
  assert.ok(ensure);
  ensure.state = "poison";

  const deps = { inquiries, defaultTenantId: "alterbooth" };
  const retried = await handleRetryPoisonJob(
    ensure.jobId,
    { actor: "user:ops" },
    deps,
  );
  assert.equal(retried.status, 200);
  if (retried.status !== 200) {
    return;
  }
  assert.equal(retried.body.status, "retried");
  assert.equal(retried.body.job.state, "queued");

  const conflict = await handleRetryPoisonJob(
    ensure.jobId,
    { actor: "user:ops" },
    deps,
  );
  assert.equal(conflict.status, 409);
});

test("AC3 cancel poison job via handler", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const inquiry = await seedInquiry(inquiries, "SUPPORT-ops-api-cancel");
  const ensure = [...inquiries.jobs.values()].find(
    (job) => job.inquiryId === inquiry.inquiryId && job.type === "ensure-github-link",
  );
  assert.ok(ensure);
  ensure.state = "poison";

  const deps = { inquiries, defaultTenantId: "alterbooth" };
  const cancelled = await handleCancelPoisonJob(
    ensure.jobId,
    { actor: "user:ops" },
    deps,
  );
  assert.equal(cancelled.status, 200);
  if (cancelled.status !== 200) {
    return;
  }
  assert.equal(cancelled.body.status, "cancelled");
  assert.equal(cancelled.body.job.state, "cancelled");

  const conflict = await handleCancelPoisonJob(
    ensure.jobId,
    { actor: "user:ops" },
    deps,
  );
  assert.equal(conflict.status, 409);
});
