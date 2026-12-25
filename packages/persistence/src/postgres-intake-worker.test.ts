import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  acceptSourceEvent,
  processFetchCanonicalIssue,
  type BacklogIssueReader,
  type CanonicalIssue,
  type IntakeRuntimeConfig,
} from "@alterock/domain";
import { newDb } from "pg-mem";
import { createIntakeRepository } from "./create-intake-repository.js";
import { INTAKE_SCHEMA_SQL } from "./intake-schema.js";
import { PostgresIntakeRepository } from "./postgres-intake-repository.js";

async function createPgMemWorker() {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  db.public.none(INTAKE_SCHEMA_SQL);
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  return {
    repository: new PostgresIntakeRepository(pool),
    pool,
  };
}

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
      title: "canonical title",
      body: "canonical body",
      createdAt: "2026-12-01T00:00:00.000Z",
      createdBy: "user-1",
      sourceUrl: `https://alterbooth.backlog.com/view/${input.issueKey}`,
    };
  }
}

async function seedQueuedJob(
  repository: PostgresIntakeRepository,
): Promise<{ jobId: string; sourceEventKey: string }> {
  const direct = await repository.acceptAtomic({
    event: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: `SUPPORT-${randomUUID().slice(0, 8)}`,
      eventType: "issue.created",
    },
    routing: {
      productIds: [],
      githubTarget: config.companyGithubDefault,
    },
    sourceEventKey: `fp:seed:${randomUUID()}`,
    correlationId: "corr-direct",
    now: "2026-12-09T12:00:00.000Z",
  });
  assert.equal(direct.outcome, "created");
  if (direct.outcome !== "created") {
    throw new Error("expected created");
  }
  return { jobId: direct.job.jobId, sourceEventKey: direct.record.sourceEventKey };
}

test("AC1 schema has inquiry natural_key unique and job lease/version columns", async () => {
  const { pool } = await createPgMemWorker();

  await pool.query(
    `INSERT INTO inquiries (
       inquiry_id, tenant_id, space_key, project_key, issue_key, natural_key,
       product_ids, share_scope, github_provider, github_repository,
       title, body, source_url, created_by, source_created_at,
       classification_status, state, schema_version, created_at
     ) VALUES (
       '11111111-1111-1111-1111-111111111111','alterbooth','ALTER','SUPPORT','SUPPORT-1',
       'alterbooth:ALTER:SUPPORT:SUPPORT-1','[]','company','github','NPCdotcom/Alterock',
       't','b','https://example','u',NULL,'pending','classification_pending',
       'InquiryAccepted.v1','2026-12-09T00:00:00.000Z'
     )`,
  );

  await assert.rejects(
    () =>
      pool.query(
        `INSERT INTO inquiries (
           inquiry_id, tenant_id, space_key, project_key, issue_key, natural_key,
           product_ids, share_scope, github_provider, github_repository,
           title, body, source_url, created_by, source_created_at,
           classification_status, state, schema_version, created_at
         ) VALUES (
           '22222222-2222-2222-2222-222222222222','alterbooth','ALTER','SUPPORT','SUPPORT-1',
           'alterbooth:ALTER:SUPPORT:SUPPORT-1','[]','company','github','NPCdotcom/Alterock',
           't2','b2','https://example','u',NULL,'pending','classification_pending',
           'InquiryAccepted.v1','2026-12-09T00:00:00.000Z'
         )`,
      ),
    /duplicate|unique|constraint/i,
  );

  await pool.query(
    `INSERT INTO intake_events (
       source_event_key, receipt_id, correlation_id, tenant_id,
       space_key, project_key, issue_key, event_type, product_ids,
       share_scope, github_provider, github_repository, state, created_at
     ) VALUES (
       'k-lease','33333333-3333-3333-3333-333333333333','c1','alterbooth',
       'ALTER','SUPPORT','SUPPORT-2','issue.created','[]',
       'company','github','NPCdotcom/Alterock','accepted','2026-12-09T00:00:00.000Z'
     )`,
  );
  await pool.query(
    `INSERT INTO intake_jobs (
       job_id, idempotency_key, job_type, source_event_key, state,
       attempts, version, lease_owner, lease_until, created_at, updated_at
     ) VALUES (
       '44444444-4444-4444-4444-444444444444','job-lease','fetch-canonical-issue','k-lease','queued',
       0,1,NULL,NULL,'2026-12-09T00:00:00.000Z','2026-12-09T00:00:00.000Z'
     )`,
  );
  const job = await pool.query(
    `SELECT attempts, version, lease_owner, updated_at FROM intake_jobs WHERE job_id = $1`,
    ["44444444-4444-4444-4444-444444444444"],
  );
  const row = job.rows[0] as
    | {
        attempts: number;
        version: number;
        lease_owner: string | null;
        updated_at: Date | string;
      }
    | undefined;
  assert.equal(row?.attempts, 0);
  assert.equal(row?.version, 1);
  assert.equal(row?.lease_owner, null);
  assert.ok(row?.updated_at);
});

test("AC2 ClaimJob: concurrent claims elect a single winner", async () => {
  const { repository } = await createPgMemWorker();
  const { jobId } = await seedQueuedJob(repository);
  const backlog = new MockBacklogReader();

  const results = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      processFetchCanonicalIssue({
        jobId,
        workerId: `worker-${i}`,
        repository,
        backlog,
        now: "2026-12-09T12:01:00.000Z",
      }),
    ),
  );

  const succeeded = results.filter((item) => item.kind === "succeeded");
  const lost = results.filter((item) => item.kind === "lost_claim");
  assert.equal(succeeded.length, 1);
  assert.equal(lost.length, 7);

  const job = await repository.getJob(jobId);
  assert.equal(job?.state, "succeeded");
});

test("AC3 ResolveInquiry + outbox are atomic and natural key is unique", async () => {
  const { repository, pool } = await createPgMemWorker();
  const { jobId } = await seedQueuedJob(repository);
  const backlog = new MockBacklogReader();

  const first = await processFetchCanonicalIssue({
    jobId,
    workerId: "worker-a",
    repository,
    backlog,
    now: "2026-12-09T12:01:00.000Z",
  });
  assert.equal(first.kind, "succeeded");

  const job = await repository.getJob(jobId);
  assert.ok(job);
  const sourceEvent = await repository.getSourceEvent(job.sourceEventKey);
  assert.ok(sourceEvent);

  const secondJob = await repository.acceptAtomic({
    event: {
      tenantId: sourceEvent.tenantId,
      spaceKey: sourceEvent.spaceKey,
      projectKey: sourceEvent.projectKey,
      issueKey: sourceEvent.issueKey,
      eventType: "issue.created",
    },
    routing: {
      productIds: [],
      githubTarget: sourceEvent.githubTarget,
    },
    sourceEventKey: `${job.sourceEventKey}:again`,
    correlationId: "corr-2",
    now: "2026-12-09T12:02:00.000Z",
  });
  assert.equal(secondJob.outcome, "created");
  if (secondJob.outcome !== "created") {
    throw new Error("expected created");
  }

  const second = await processFetchCanonicalIssue({
    jobId: secondJob.job.jobId,
    workerId: "worker-b",
    repository,
    backlog,
    now: "2026-12-09T12:03:00.000Z",
  });
  assert.equal(second.kind, "succeeded");
  if (first.kind === "succeeded" && second.kind === "succeeded") {
    assert.equal(second.inquiry.inquiryId, first.inquiry.inquiryId);
    assert.equal(second.created, false);
  }

  const inquiries = await pool.query("SELECT * FROM inquiries");
  const outbox = await pool.query("SELECT * FROM outbox_events");
  assert.equal(inquiries.rowCount, 1);
  assert.ok((outbox.rowCount ?? 0) >= 1);
});

test("AC4 complete/fail respect version; stale version is ignored", async () => {
  const { repository } = await createPgMemWorker();
  const { jobId } = await seedQueuedJob(repository);

  const claimed = await repository.claimJob({
    jobId,
    workerId: "worker-a",
    now: "2026-12-09T12:01:00.000Z",
    leaseMs: 30_000,
  });
  assert.equal(claimed.outcome, "claimed");
  if (claimed.outcome !== "claimed") {
    throw new Error("expected claimed");
  }

  const stale = await repository.completeFetchJob({
    jobId,
    version: claimed.job.version - 1,
    now: "2026-12-09T12:02:00.000Z",
    correlationId: "corr",
  });
  assert.equal(stale, null);

  const failed = await repository.failFetchJob({
    jobId,
    version: claimed.job.version,
    now: "2026-12-09T12:03:00.000Z",
    correlationId: "corr",
    category: "transient_dependency",
    nextState: "retry_wait",
  });
  assert.equal(failed?.state, "retry_wait");
  assert.equal(failed?.lastErrorCategory, "transient_dependency");
});

test("AC5 createIntakeRepository memory mode exposes worker methods", async () => {
  const previous = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  const created = await createIntakeRepository({});
  assert.equal(created.mode, "memory");
  assert.equal(typeof created.repository.claimJob, "function");
  assert.equal(typeof created.repository.resolveInquiryAtomic, "function");

  const { repository } = await createPgMemWorker();
  assert.equal(typeof repository.claimJob, "function");
  assert.equal(typeof repository.resolveInquiryAtomic, "function");

  if (previous === undefined) {
    delete process.env.DATABASE_URL;
  } else {
    process.env.DATABASE_URL = previous;
  }
});

test("acceptSourceEvent still works against PostgresIntakeRepository", async () => {
  const { repository } = await createPgMemWorker();
  const result = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-99",
      eventType: "issue.created",
      notificationId: "n-accept-still",
      title: "t",
      body: "b",
    },
    providedSecret: "secret-1",
    config,
    repository,
  });
  assert.equal(result.kind, "accepted");
});

test("links for many inquiries are read in one query", async () => {
  const { pool, repository } = await createPgMemWorker();
  const linked = "11111111-1111-1111-1111-111111111111";
  const unlinked = "22222222-2222-2222-2222-222222222222";
  await pool.query(
    `INSERT INTO external_links (
       link_id, natural_key, inquiry_id, provider, repository, state, marker,
       version, created_at, updated_at
     ) VALUES (
       '33333333-3333-3333-3333-333333333333','k','${linked}','github','o/r',
       'creating','m',1,'2026-12-25T00:00:00.000Z','2026-12-25T00:00:00.000Z'
     )`,
  );
  const links = await repository.listExternalLinksByInquiryIds([linked, unlinked]);
  assert.deepEqual([...links.keys()], [linked]);
  assert.equal(links.get(linked)?.state, "creating");
  assert.equal((await repository.listExternalLinksByInquiryIds([])).size, 0);
});
