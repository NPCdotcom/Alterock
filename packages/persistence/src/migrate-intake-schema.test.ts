import assert from "node:assert/strict";
import test from "node:test";
import { newDb } from "pg-mem";
import {
  applyIntakeMigrations,
  type IntakeMigrationId,
} from "./migrate-intake-schema.js";

const LEGACY_INTAKE_SQL = `
CREATE TABLE intake_events (
  source_event_key TEXT PRIMARY KEY,
  receipt_id UUID NOT NULL,
  correlation_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  space_key TEXT NOT NULL,
  project_key TEXT NOT NULL,
  issue_key TEXT NOT NULL,
  event_type TEXT NOT NULL,
  product_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  share_scope TEXT NOT NULL DEFAULT 'company',
  github_provider TEXT NOT NULL,
  github_repository TEXT NOT NULL,
  state TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE intake_jobs (
  job_id UUID PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  job_type TEXT NOT NULL,
  source_event_key TEXT NOT NULL REFERENCES intake_events(source_event_key),
  inquiry_id UUID,
  state TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  lease_owner TEXT,
  lease_until TIMESTAMPTZ,
  last_error_category TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);
`;

async function createLegacyPool() {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  db.public.none(LEGACY_INTAKE_SQL);
  const { Pool } = db.adapters.createPg();
  return new Pool();
}

async function columnNames(pool: {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<{ column_name: string }> }>;
}): Promise<string[]> {
  const result = await pool.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_name = 'intake_jobs'
       AND column_name IN ('next_attempt_at', 'transport_state')
     ORDER BY column_name`,
  );
  return result.rows.map((row) => row.column_name);
}

test("AC1 legacy intake_jobs gains next_attempt_at and transport_state", async () => {
  const pool = await createLegacyPool();
  await pool.query(
    `INSERT INTO intake_events (
       source_event_key, receipt_id, correlation_id, tenant_id,
       space_key, project_key, issue_key, event_type, product_ids,
       share_scope, github_provider, github_repository, state, created_at
     ) VALUES (
       'k-legacy','11111111-1111-1111-1111-111111111111','c1','alterbooth',
       'ALTER','SUPPORT','SUPPORT-1','issue.created','[]',
       'company','github','NPCdotcom/Alterock','accepted','2026-12-09T00:00:00.000Z'
     )`,
  );
  await pool.query(
    `INSERT INTO intake_jobs (
       job_id, idempotency_key, job_type, source_event_key, state,
       attempts, version, created_at, updated_at
     ) VALUES (
       '22222222-2222-2222-2222-222222222222','job-legacy','fetch-canonical-issue','k-legacy','queued',
       0,1,'2026-12-09T00:00:00.000Z','2026-12-09T00:00:00.000Z'
     )`,
  );

  assert.deepEqual(await columnNames(pool), []);

  const first = await applyIntakeMigrations(pool, "2026-12-09T12:00:00.000Z");
  assert.deepEqual(first.applied, [
    "2026-12-09-ensure-intake-jobs-backoff-transport-columns",
    "2026-12-09-ensure-intake-jobs-transport-lease-columns",
    "2026-12-09-ensure-outbox-events-lease-columns",
    "2026-12-09-ensure-inquiries-labels-column",
    "2026-12-10-ensure-inquiries-label-confirmation-status",
  ] satisfies IntakeMigrationId[]);
  assert.deepEqual(await columnNames(pool), [
    "next_attempt_at",
    "transport_state",
  ]);
});

test("AC2 re-apply is idempotent without duplicate migration rows", async () => {
  const pool = await createLegacyPool();
  const first = await applyIntakeMigrations(pool, "2026-12-09T12:00:00.000Z");
  const second = await applyIntakeMigrations(pool, "2026-12-09T12:01:00.000Z");

  assert.equal(first.applied.length, 5);
  assert.deepEqual(second.applied, []);
  assert.deepEqual(second.skipped, [
    "2026-12-09-ensure-intake-jobs-backoff-transport-columns",
    "2026-12-09-ensure-intake-jobs-transport-lease-columns",
    "2026-12-09-ensure-outbox-events-lease-columns",
    "2026-12-09-ensure-inquiries-labels-column",
    "2026-12-10-ensure-inquiries-label-confirmation-status",
  ]);

  const rows = await pool.query(`SELECT id FROM schema_migrations`);
  assert.equal(rows.rowCount, 5);
});

test("AC3 existing rows get transport_state pending by default", async () => {
  const pool = await createLegacyPool();
  await pool.query(
    `INSERT INTO intake_events (
       source_event_key, receipt_id, correlation_id, tenant_id,
       space_key, project_key, issue_key, event_type, product_ids,
       share_scope, github_provider, github_repository, state, created_at
     ) VALUES (
       'k-pending','33333333-3333-3333-3333-333333333333','c2','alterbooth',
       'ALTER','SUPPORT','SUPPORT-2','issue.created','[]',
       'company','github','NPCdotcom/Alterock','accepted','2026-12-09T00:00:00.000Z'
     )`,
  );
  await pool.query(
    `INSERT INTO intake_jobs (
       job_id, idempotency_key, job_type, source_event_key, state,
       attempts, version, created_at, updated_at
     ) VALUES (
       '44444444-4444-4444-4444-444444444444','job-pending','fetch-canonical-issue','k-pending','queued',
       0,1,'2026-12-09T00:00:00.000Z','2026-12-09T00:00:00.000Z'
     )`,
  );

  await applyIntakeMigrations(pool, "2026-12-09T12:00:00.000Z");
  const job = await pool.query(
    `SELECT transport_state FROM intake_jobs WHERE job_id = $1`,
    ["44444444-4444-4444-4444-444444444444"],
  );
  assert.equal(job.rows[0]?.transport_state, "pending");
});

test("AC4 createIntakeRepository(postgres pool) applies migrations", async () => {
  const { createIntakeRepository } = await import("./create-intake-repository.js");
  const pool = await createLegacyPool();
  const created = await createIntakeRepository({ pool });
  assert.equal(created.mode, "postgres");
  assert.deepEqual(await columnNames(pool), [
    "next_attempt_at",
    "transport_state",
  ]);
  const rows = await pool.query(`SELECT id FROM schema_migrations`);
  assert.equal(rows.rowCount, 5);
});

test("AC5 schema_migrations records applied id", async () => {
  const pool = await createLegacyPool();
  await applyIntakeMigrations(pool, "2026-12-09T12:00:00.000Z");
  const rows = await pool.query(
    `SELECT id, applied_at FROM schema_migrations ORDER BY id`,
  );
  assert.equal(rows.rowCount, 5);
  const ids = rows.rows.map((row: { id: string }) => row.id);
  assert.deepEqual(new Set(ids), new Set([
    "2026-12-09-ensure-intake-jobs-backoff-transport-columns",
    "2026-12-09-ensure-intake-jobs-transport-lease-columns",
    "2026-12-09-ensure-outbox-events-lease-columns",
    "2026-12-09-ensure-inquiries-labels-column",
    "2026-12-10-ensure-inquiries-label-confirmation-status",
  ]));
  assert.ok(rows.rows[0]?.applied_at);
});

test("AC6 legacy inquiries gains labels column", async () => {
  const pool = await createLegacyPool();
  await pool.query(`
CREATE TABLE inquiries (
  inquiry_id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  space_key TEXT NOT NULL,
  project_key TEXT NOT NULL,
  issue_key TEXT NOT NULL,
  natural_key TEXT NOT NULL UNIQUE,
  product_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  share_scope TEXT NOT NULL DEFAULT 'company',
  github_provider TEXT NOT NULL,
  github_repository TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  source_url TEXT NOT NULL,
  created_by TEXT,
  source_created_at TIMESTAMPTZ,
  classification_status TEXT NOT NULL,
  state TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
)`);
  await applyIntakeMigrations(pool, "2026-12-09T12:00:00.000Z");
  const labels = await pool.query(
    `SELECT labels, label_confirmation_status FROM inquiries LIMIT 0`,
  );
  assert.ok(labels);
  await pool.query(
    `INSERT INTO inquiries (
       inquiry_id, tenant_id, space_key, project_key, issue_key, natural_key,
       product_ids, share_scope, github_provider, github_repository,
       title, body, source_url, classification_status, label_confirmation_status,
       state, schema_version, created_at
     ) VALUES (
       'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','alterbooth','ALTER','SUPPORT','SUPPORT-9',
       'alterbooth:ALTER:SUPPORT:SUPPORT-9','[]','company','github','NPCdotcom/Alterock',
       't','b','https://example','pending','none','classification_pending',
       'InquiryAccepted.v1','2026-12-10T00:00:00.000Z'
     )`,
  );
  const row = await pool.query(
    `SELECT label_confirmation_status FROM inquiries WHERE issue_key = 'SUPPORT-9'`,
  );
  assert.equal(row.rows[0]?.label_confirmation_status, "none");
});
