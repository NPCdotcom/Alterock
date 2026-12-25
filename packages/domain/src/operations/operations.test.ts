import assert from "node:assert/strict";
import test from "node:test";
import { InMemoryAuditRepository } from "../audit/in-memory-audit-repository.js";
import { listAuditRecords } from "../audit/list-audit-records.js";
import { acceptSourceEvent } from "../intake/accept-source-event.js";
import { InMemoryIntakeRepository } from "../intake/in-memory-repository.js";
import { processFetchCanonicalIssue } from "../intake/fetch-canonical-issue.js";
import type {
  BacklogIssueReader,
  CanonicalIssue,
  IntakeRuntimeConfig,
} from "../intake/types.js";
import { cancelPoisonJob } from "./cancel-poison-job.js";
import { listOperationsInquiries } from "./list-operations-inquiries.js";
import { retryPoisonJob } from "./retry-poison-job.js";

const config: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [
    { spaceKey: "ALTER", projectKey: "SUPPORT", productIds: ["prod-a"] },
    { spaceKey: "ALTER", projectKey: "BILLING", productIds: ["prod-b"] },
  ],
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
      title: `Title ${input.issueKey}`,
      body: "body",
      createdAt: "2026-12-01T00:00:00.000Z",
      createdBy: "user-1",
      sourceUrl: `https://alterbooth.backlog.com/view/${input.issueKey}`,
    };
  }
}

async function acceptAndFetch(
  repository: InMemoryIntakeRepository,
  input: { projectKey: string; issueKey: string; notificationId: string },
) {
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: input.projectKey,
      issueKey: input.issueKey,
      eventType: "issue.created",
      notificationId: input.notificationId,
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
    workerId: `worker-${input.issueKey}`,
    repository,
    backlog: new MockBacklogReader(),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    throw new Error("fetch failed");
  }
  return fetched.inquiry;
}

test("AC1/AC2 list ops inquiries with product filter", async () => {
  const repository = new InMemoryIntakeRepository();
  const a = await acceptAndFetch(repository, {
    projectKey: "SUPPORT",
    issueKey: "SUPPORT-ops-1",
    notificationId: "n-ops-1",
  });
  await acceptAndFetch(repository, {
    projectKey: "BILLING",
    issueKey: "BILLING-ops-1",
    notificationId: "n-ops-2",
  });

  const all = await listOperationsInquiries({
    tenantId: "alterbooth",
    repository,
  });
  assert.equal(all.kind, "listed");
  if (all.kind !== "listed") {
    return;
  }
  assert.equal(all.rows.length, 2);

  const filtered = await listOperationsInquiries({
    tenantId: "alterbooth",
    productId: "prod-a",
    repository,
  });
  assert.equal(filtered.kind, "listed");
  if (filtered.kind !== "listed") {
    return;
  }
  assert.equal(filtered.rows.length, 1);
  assert.equal(filtered.rows[0]?.inquiryId, a.inquiryId);
  assert.deepEqual(filtered.rows[0]?.productIds, ["prod-a"]);
});

test("AC3 focus=attention returns stuck/failed only", async () => {
  const repository = new InMemoryIntakeRepository();
  const inquiry = await acceptAndFetch(repository, {
    projectKey: "SUPPORT",
    issueKey: "SUPPORT-ops-att",
    notificationId: "n-ops-att",
  });
  await acceptAndFetch(repository, {
    projectKey: "SUPPORT",
    issueKey: "SUPPORT-ops-ok",
    notificationId: "n-ops-ok",
  });

  // Force a poison job on first inquiry's ensure-github-link if present, else mark a job poison.
  const ensureJob = [...repository.jobs.values()].find(
    (job) => job.inquiryId === inquiry.inquiryId && job.type === "ensure-github-link",
  );
  assert.ok(ensureJob);
  ensureJob.state = "poison";
  ensureJob.lastErrorCategory = "permanent_dependency";

  const listed = await listOperationsInquiries({
    tenantId: "alterbooth",
    focus: "attention",
    repository,
  });
  assert.equal(listed.kind, "listed");
  if (listed.kind !== "listed") {
    return;
  }
  assert.equal(listed.rows.length, 1);
  assert.equal(listed.rows[0]?.inquiryId, inquiry.inquiryId);
  assert.equal(listed.rows[0]?.attention, "failed");
});

test("AC4 retry poison job queues and audits", async () => {
  const repository = new InMemoryIntakeRepository();
  const audits = new InMemoryAuditRepository();
  const inquiry = await acceptAndFetch(repository, {
    projectKey: "SUPPORT",
    issueKey: "SUPPORT-ops-retry",
    notificationId: "n-ops-retry",
  });
  const ensureJob = [...repository.jobs.values()].find(
    (job) => job.inquiryId === inquiry.inquiryId && job.type === "ensure-github-link",
  );
  assert.ok(ensureJob);
  ensureJob.state = "poison";

  const retried = await retryPoisonJob({
    jobId: ensureJob.jobId,
    actor: "user:ops",
    repository,
    auditRepository: audits,
    now: "2026-12-10T09:00:00.000Z",
  });
  assert.equal(retried.kind, "retried");
  if (retried.kind !== "retried") {
    return;
  }
  assert.equal(retried.job.state, "queued");

  const again = await retryPoisonJob({
    jobId: ensureJob.jobId,
    actor: "user:ops",
    repository,
  });
  assert.equal(again.kind, "not_poison");

  const audit = await listAuditRecords({
    inquiryId: inquiry.inquiryId,
    repository: audits,
  });
  assert.equal(audit.kind, "listed");
  if (audit.kind !== "listed") {
    return;
  }
  assert.ok(audit.records.some((r) => r.action === "job.poison_retried"));
});

test("AC cancel: poison → cancelled with audit; attention clears", async () => {
  const repository = new InMemoryIntakeRepository();
  const audits = new InMemoryAuditRepository();
  const inquiry = await acceptAndFetch(repository, {
    projectKey: "SUPPORT",
    issueKey: "SUPPORT-ops-cancel",
    notificationId: "n-ops-cancel",
  });
  const ensureJob = [...repository.jobs.values()].find(
    (job) => job.inquiryId === inquiry.inquiryId && job.type === "ensure-github-link",
  );
  assert.ok(ensureJob);
  ensureJob.state = "poison";

  const cancelled = await cancelPoisonJob({
    jobId: ensureJob.jobId,
    actor: "user:ops",
    repository,
    auditRepository: audits,
    now: "2026-12-10T09:10:00.000Z",
  });
  assert.equal(cancelled.kind, "cancelled");
  if (cancelled.kind !== "cancelled") {
    return;
  }
  assert.equal(cancelled.job.state, "cancelled");

  const notPoison = await cancelPoisonJob({
    jobId: ensureJob.jobId,
    actor: "user:ops",
    repository,
  });
  assert.equal(notPoison.kind, "not_poison");

  const attention = await listOperationsInquiries({
    tenantId: "alterbooth",
    focus: "attention",
    repository,
  });
  assert.equal(attention.kind, "listed");
  if (attention.kind !== "listed") {
    return;
  }
  assert.equal(attention.rows.length, 0);

  const audit = await listAuditRecords({
    inquiryId: inquiry.inquiryId,
    repository: audits,
  });
  assert.equal(audit.kind, "listed");
  if (audit.kind !== "listed") {
    return;
  }
  assert.ok(audit.records.some((r) => r.action === "job.poison_cancelled"));
});

test("list asks the database a fixed number of times, whatever the row count", async () => {
  const repository = new InMemoryIntakeRepository();
  for (const n of [1, 2, 3]) {
    await acceptAndFetch(repository, {
      projectKey: "SUPPORT",
      issueKey: `SUPPORT-batch-${n}`,
      notificationId: `n-batch-${n}`,
    });
  }
  let calls = 0;
  const counted = new Proxy(repository, {
    get(target, key) {
      const value = Reflect.get(target, key, target) as unknown;
      return typeof value === "function"
        ? (...args: unknown[]) => {
            calls += 1;
            return (value as (...a: unknown[]) => unknown).apply(target, args);
          }
        : value;
    },
  });
  const listed = await listOperationsInquiries({
    tenantId: "alterbooth",
    repository: counted,
  });
  assert.equal(listed.kind === "listed" && listed.rows.length, 3);
  assert.equal(calls, 3);
});
