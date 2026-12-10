import assert from "node:assert/strict";
import test from "node:test";
import { acceptSourceEvent } from "./accept-source-event.js";
import {
  GitHubConnectorError,
  processEnsureGitHubLink,
} from "./ensure-github-link.js";
import { processFetchCanonicalIssue } from "./fetch-canonical-issue.js";
import { InMemoryIntakeRepository } from "./in-memory-repository.js";
import type {
  BacklogIssueReader,
  CanonicalIssue,
  GitHubIssueRef,
  GitHubIssueWriter,
  IntakeRuntimeConfig,
  RawBacklogWebhook,
} from "./types.js";
import { githubInquiryMarker } from "./types.js";

const baseConfig: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [{ spaceKey: "ALTER", projectKey: "SUPPORT", productIds: [] }],
};

const validRaw: RawBacklogWebhook = {
  tenantId: "alterbooth",
  spaceKey: "ALTER",
  projectKey: "SUPPORT",
  issueKey: "SUPPORT-12",
  eventType: "issue.created",
  notificationId: "n-gh-1",
  title: "webhook title",
  body: "webhook body",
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
      title: "canonical title",
      body: "canonical body",
      createdAt: "2026-12-01T00:00:00.000Z",
      createdBy: "user-1",
      sourceUrl: `https://alterbooth.backlog.com/view/${input.issueKey}`,
    };
  }
}

class MockGitHubWriter implements GitHubIssueWriter {
  readonly issues = new Map<string, GitHubIssueRef & { body: string; title: string }>();
  createCalls = 0;
  nextError: GitHubConnectorError | null = null;
  private seq = 1;

  async findByMarker(input: {
    repository: string;
    marker: string;
  }): Promise<GitHubIssueRef | null> {
    for (const issue of this.issues.values()) {
      if (issue.body.includes(input.marker)) {
        return { number: issue.number, url: issue.url };
      }
    }
    return null;
  }

  async createIssue(input: {
    repository: string;
    title: string;
    body: string;
    marker: string;
  }): Promise<GitHubIssueRef> {
    this.createCalls += 1;
    if (this.nextError) {
      const error = this.nextError;
      this.nextError = null;
      throw error;
    }
    const number = this.seq++;
    const ref = {
      number,
      url: `https://github.com/${input.repository}/issues/${number}`,
      title: input.title,
      body: input.body,
    };
    this.issues.set(`${input.repository}#${number}`, ref);
    return { number: ref.number, url: ref.url };
  }
}

async function seedEnsureJob(repository: InMemoryIntakeRepository): Promise<{
  ensureJobId: string;
  inquiryId: string;
}> {
  const accepted = await acceptSourceEvent({
    raw: validRaw,
    providedSecret: "secret-1",
    config: baseConfig,
    repository,
    correlationId: "corr-gh",
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(accepted.kind, "accepted");
  const fetchJob = [...repository.jobs.values()].find(
    (job) => job.type === "fetch-canonical-issue",
  );
  assert.ok(fetchJob);

  const fetched = await processFetchCanonicalIssue({
    jobId: fetchJob.jobId,
    workerId: "worker-fetch",
    repository,
    backlog: new MockBacklogReader(),
    now: "2026-12-09T12:01:00.000Z",
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    throw new Error("expected fetch success");
  }

  const ensureJob = [...repository.jobs.values()].find(
    (job) => job.type === "ensure-github-link",
  );
  assert.ok(ensureJob);
  return { ensureJobId: ensureJob.jobId, inquiryId: fetched.inquiry.inquiryId };
}

test("AC1 Inquiry create enqueues ensure-github-link job", async () => {
  const repository = new InMemoryIntakeRepository();
  const { ensureJobId, inquiryId } = await seedEnsureJob(repository);
  const job = await repository.getJob(ensureJobId);
  assert.equal(job?.type, "ensure-github-link");
  assert.equal(job?.inquiryId, inquiryId);
  assert.equal(job?.idempotencyKey, `ensure-github-link:${inquiryId}:1`);
  assert.equal(job?.state, "queued");
});

test("AC2 same inquiry yields one ExternalLink / one Issue", async () => {
  const repository = new InMemoryIntakeRepository();
  const { ensureJobId, inquiryId } = await seedEnsureJob(repository);
  const github = new MockGitHubWriter();

  const first = await processEnsureGitHubLink({
    jobId: ensureJobId,
    workerId: "worker-a",
    repository,
    github,
    now: "2026-12-09T12:02:00.000Z",
  });
  assert.equal(first.kind, "succeeded");

  // Re-queue a second job for same inquiry (simulates duplicate delivery intent).
  repository.jobs.set("job-dup", {
    jobId: "job-dup",
    idempotencyKey: `ensure-github-link:${inquiryId}:dup`,
    type: "ensure-github-link",
    sourceEventKey: "x",
    inquiryId,
    state: "queued",
    attempts: 0,
    version: 1,
    transportState: "pending",
    createdAt: "2026-12-09T12:03:00.000Z",
    updatedAt: "2026-12-09T12:03:00.000Z",
  });

  const second = await processEnsureGitHubLink({
    jobId: "job-dup",
    workerId: "worker-b",
    repository,
    github,
    now: "2026-12-09T12:04:00.000Z",
  });
  assert.equal(second.kind, "succeeded");
  assert.equal(github.createCalls, 1);
  assert.equal(repository.links.size, 1);
  if (first.kind === "succeeded" && second.kind === "succeeded") {
    assert.equal(second.link.linkId, first.link.linkId);
    assert.equal(second.createdIssue, false);
  }
});

test("AC3 Issue uses inquiry snapshot title/body and marker", async () => {
  const repository = new InMemoryIntakeRepository();
  const { ensureJobId, inquiryId } = await seedEnsureJob(repository);
  const github = new MockGitHubWriter();

  const result = await processEnsureGitHubLink({
    jobId: ensureJobId,
    workerId: "worker-a",
    repository,
    github,
    now: "2026-12-09T12:02:00.000Z",
  });
  assert.equal(result.kind, "succeeded");
  const created = [...github.issues.values()][0];
  assert.ok(created);
  assert.equal(created.title, "canonical title");
  assert.match(created.body, /canonical body/);
  assert.match(created.body, new RegExp(githubInquiryMarker(inquiryId)));
  assert.doesNotMatch(created.body, /webhook body/);
});

test("AC4 unknown_outcome marks reconciliation and suppresses recreate", async () => {
  const repository = new InMemoryIntakeRepository();
  const { ensureJobId, inquiryId } = await seedEnsureJob(repository);
  const github = new MockGitHubWriter();
  github.nextError = new GitHubConnectorError("unknown_outcome", "timeout after write");

  const first = await processEnsureGitHubLink({
    jobId: ensureJobId,
    workerId: "worker-a",
    repository,
    github,
    now: "2026-12-09T12:02:00.000Z",
  });
  assert.equal(first.kind, "retry_wait");
  const link = await repository.getExternalLinkByInquiry(inquiryId);
  assert.equal(link?.state, "reconciliation_required");
  assert.equal(github.createCalls, 1);

  const job = [...repository.jobs.values()].find((item) => item.type === "ensure-github-link");
  assert.ok(job);
  // Reset job to queued for second attempt.
  repository.jobs.set(job.jobId, {
    ...job,
    state: "queued",
    version: job.version + 1,
    leaseOwner: undefined,
    leaseUntil: undefined,
  });

  const second = await processEnsureGitHubLink({
    jobId: job.jobId,
    workerId: "worker-b",
    repository,
    github,
    now: "2026-12-09T12:03:00.000Z",
  });
  assert.equal(second.kind, "retry_wait");
  assert.equal(github.createCalls, 1);
});

test("AC5 transient -> retry_wait, permanent -> poison", async () => {
  const transientRepo = new InMemoryIntakeRepository();
  const { ensureJobId: transientJobId } = await seedEnsureJob(transientRepo);
  const transientGithub = new MockGitHubWriter();
  transientGithub.nextError = new GitHubConnectorError(
    "destination_throttled",
    "429",
  );

  const transient = await processEnsureGitHubLink({
    jobId: transientJobId,
    workerId: "worker-a",
    repository: transientRepo,
    github: transientGithub,
    now: "2026-12-09T12:02:00.000Z",
  });
  assert.equal(transient.kind, "retry_wait");

  const poisonRepo = new InMemoryIntakeRepository();
  const { ensureJobId: poisonJobId } = await seedEnsureJob(poisonRepo);
  const poisonGithub = new MockGitHubWriter();
  poisonGithub.nextError = new GitHubConnectorError(
    "permanent_dependency",
    "forbidden",
  );

  const poison = await processEnsureGitHubLink({
    jobId: poisonJobId,
    workerId: "worker-a",
    repository: poisonRepo,
    github: poisonGithub,
    now: "2026-12-09T12:02:00.000Z",
  });
  assert.equal(poison.kind, "poison");
});
