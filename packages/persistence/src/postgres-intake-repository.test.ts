import assert from "node:assert/strict";
import test from "node:test";
import { acceptSourceEvent, type IntakeRuntimeConfig } from "@alterock/domain";
import { newDb } from "pg-mem";
import { INTAKE_SCHEMA_SQL } from "./intake-schema.js";
import { PostgresIntakeRepository } from "./postgres-intake-repository.js";

async function createPgMemRepository() {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  db.public.none(INTAKE_SCHEMA_SQL);
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  return {
    repository: new PostgresIntakeRepository(pool),
    pool,
    db,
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

const raw = {
  tenantId: "alterbooth",
  spaceKey: "ALTER",
  projectKey: "SUPPORT",
  issueKey: "SUPPORT-12",
  eventType: "issue.created",
  notificationId: "n-pg-1",
  title: "Cannot login",
  body: "details",
};

test("AC1 schema enforces unique source_event_key and job idempotency_key", async () => {
  const { pool } = await createPgMemRepository();

  await pool.query(
    `INSERT INTO intake_events (
       source_event_key, receipt_id, correlation_id, tenant_id,
       space_key, project_key, issue_key, event_type, product_ids,
       share_scope, github_provider, github_repository, state, created_at
     ) VALUES (
       'k1','11111111-1111-1111-1111-111111111111','c1','alterbooth',
       'ALTER','SUPPORT','SUPPORT-1','issue.created','[]',
       'company','github','NPCdotcom/Alterock','accepted','2026-12-09T00:00:00.000Z'
     )`,
  );

  await assert.rejects(
    () =>
      pool.query(
        `INSERT INTO intake_events (
           source_event_key, receipt_id, correlation_id, tenant_id,
           space_key, project_key, issue_key, event_type, product_ids,
           share_scope, github_provider, github_repository, state, created_at
         ) VALUES (
           'k1','22222222-2222-2222-2222-222222222222','c2','alterbooth',
           'ALTER','SUPPORT','SUPPORT-1','issue.created','[]',
           'company','github','NPCdotcom/Alterock','accepted','2026-12-09T00:00:00.000Z'
         )`,
      ),
    /duplicate|unique|constraint/i,
  );

  await pool.query(
    `INSERT INTO intake_jobs (
       job_id, idempotency_key, job_type, source_event_key, state,
       attempts, version, created_at, updated_at
     ) VALUES (
       '33333333-3333-3333-3333-333333333333','job-key','fetch-canonical-issue','k1','queued',
       0,1,'2026-12-09T00:00:00.000Z','2026-12-09T00:00:00.000Z'
     )`,
  );

  await assert.rejects(
    () =>
      pool.query(
        `INSERT INTO intake_jobs (
           job_id, idempotency_key, job_type, source_event_key, state,
           attempts, version, created_at, updated_at
         ) VALUES (
           '44444444-4444-4444-4444-444444444444','job-key','fetch-canonical-issue','k1','queued',
           0,1,'2026-12-09T00:00:00.000Z','2026-12-09T00:00:00.000Z'
         )`,
      ),
    /duplicate|unique|constraint/i,
  );
});

test("AC2 persists event+job+transition in one accept", async () => {
  const { repository, pool } = await createPgMemRepository();
  const result = await acceptSourceEvent({
    raw,
    providedSecret: "secret-1",
    config,
    repository,
    correlationId: "corr-pg-1",
    now: "2026-12-09T12:00:00.000Z",
  });

  assert.equal(result.kind, "accepted");

  const events = await pool.query("SELECT * FROM intake_events");
  const jobs = await pool.query("SELECT * FROM intake_jobs");
  const transitions = await pool.query("SELECT * FROM transition_records");

  assert.equal(events.rowCount, 1);
  assert.equal(jobs.rowCount, 1);
  assert.equal(transitions.rowCount, 1);
  assert.equal(jobs.rows[0]?.job_type, "fetch-canonical-issue");
});

test("AC3 duplicate key converges without extra rows", async () => {
  const { repository, pool } = await createPgMemRepository();

  const first = await acceptSourceEvent({
    raw,
    providedSecret: "secret-1",
    config,
    repository,
    correlationId: "corr-1",
  });
  const second = await acceptSourceEvent({
    raw,
    providedSecret: "secret-1",
    config,
    repository,
    correlationId: "corr-2",
  });

  assert.equal(first.kind, "accepted");
  assert.equal(second.kind, "duplicate");
  if (first.kind === "accepted" && second.kind === "duplicate") {
    assert.equal(second.receiptId, first.receiptId);
  }

  const events = await pool.query("SELECT * FROM intake_events");
  const jobs = await pool.query("SELECT * FROM intake_jobs");
  assert.equal(events.rowCount, 1);
  assert.equal(jobs.rowCount, 1);
});

test("AC4 aborted persistence surfaces as unavailable 503", async () => {
  const { repository, pool } = await createPgMemRepository();
  const originalConnect = pool.connect.bind(pool);
  pool.connect = async () => {
    const client = await originalConnect();
    const originalQuery = client.query.bind(client);
    client.query = ((...args: unknown[]) => {
      const text = String(args[0] ?? "");
      if (text.startsWith("INSERT INTO intake_events")) {
        return Promise.reject(new Error("simulated disk failure"));
      }
      return originalQuery(...(args as Parameters<typeof originalQuery>));
    }) as typeof client.query;
    return client;
  };

  const result = await acceptSourceEvent({
    raw: { ...raw, notificationId: "n-fail" },
    providedSecret: "secret-1",
    config,
    repository,
  });

  assert.equal(result.kind, "unavailable");
  if (result.kind === "unavailable") {
    assert.equal(result.httpStatus, 503);
  }

  const events = await pool.query("SELECT * FROM intake_events");
  assert.equal(events.rowCount, 0);
});

test("AC5 createIntakeRepository uses memory without DATABASE_URL", async () => {
  const { createIntakeRepository } = await import("./create-intake-repository.js");
  const previous = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;

  const created = await createIntakeRepository({});
  assert.equal(created.mode, "memory");

  if (previous === undefined) {
    delete process.env.DATABASE_URL;
  } else {
    process.env.DATABASE_URL = previous;
  }
});
