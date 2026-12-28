import { productCopyRecord } from "@alterock/domain";
import type { Pool, PoolClient } from "pg";
import { AUDIT_SCHEMA_SQL } from "./audit-schema.js";
import { retryMigration } from "./retry-migration.js";

export type AuditMigrationId =
  | "2026-12-10-ensure-audit-records-table"
  | "2026-12-28-remove-product-text-from-deletions";

export type AuditMigration = {
  id: AuditMigrationId;
  up: (client: Pool | PoolClient) => Promise<void>;
};

export type ApplyAuditMigrationsResult = {
  applied: AuditMigrationId[];
  skipped: AuditMigrationId[];
};

const SCHEMA_MIGRATIONS_SQL = `
CREATE TABLE schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL
);
`;

async function tableExists(
  client: Pool | PoolClient,
  tableName: string,
): Promise<boolean> {
  const result = await client.query(
    `SELECT 1
     FROM information_schema.tables
     WHERE table_name = $1`,
    [tableName],
  );
  return (result.rowCount ?? 0) > 0;
}

async function ensureTable(
  client: Pool | PoolClient,
  tableName: string,
  createSql: string,
): Promise<void> {
  if (await tableExists(client, tableName)) {
    return;
  }
  try {
    await client.query(createSql);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/already exists/i.test(message) || (await tableExists(client, tableName))) {
      return;
    }
    throw error;
  }
}

async function ensureAuditRecordsTable(
  client: Pool | PoolClient,
): Promise<void> {
  if (await tableExists(client, "audit_records")) {
    return;
  }
  await client.query(AUDIT_SCHEMA_SQL);
}

/** Records of deleted copies of product files used to hold the whole text. */
async function removeProductTextFromDeletions(
  client: Pool | PoolClient,
): Promise<void> {
  const { rows } = await client.query<{
    audit_id: string;
    detail: { homeId?: string; body?: string; source?: { type: string; url?: string } };
  }>(
    `SELECT audit_id, detail FROM audit_records
     WHERE action = 'knowledge_document.deleted'`,
  );
  for (const { audit_id: auditId, detail } of rows) {
    const { homeId, body, source } = detail ?? {};
    if (source?.type !== "github" || body === undefined) continue;
    await client.query(
      `UPDATE audit_records SET detail = $2::jsonb WHERE audit_id = $1`,
      [auditId, JSON.stringify({ homeId, ...productCopyRecord({ source, body }) })],
    );
  }
}

export const AUDIT_MIGRATIONS: AuditMigration[] = [
  {
    id: "2026-12-10-ensure-audit-records-table",
    up: ensureAuditRecordsTable,
  },
  {
    id: "2026-12-28-remove-product-text-from-deletions",
    up: removeProductTextFromDeletions,
  },
];

export async function applyAuditMigrations(
  client: Pool | PoolClient,
  now: string = new Date().toISOString(),
): Promise<ApplyAuditMigrationsResult> {
  return retryMigration(() => applyOnce(client, now));
}

async function applyOnce(
  client: Pool | PoolClient,
  now: string,
): Promise<ApplyAuditMigrationsResult> {
  await ensureTable(client, "schema_migrations", SCHEMA_MIGRATIONS_SQL);

  const applied: AuditMigrationId[] = [];
  const skipped: AuditMigrationId[] = [];

  for (const migration of AUDIT_MIGRATIONS) {
    const existing = await client.query(
      `SELECT 1 FROM schema_migrations WHERE id = $1`,
      [migration.id],
    );
    if ((existing.rowCount ?? 0) > 0) {
      skipped.push(migration.id);
      continue;
    }
    await migration.up(client);
    await client.query(
      `INSERT INTO schema_migrations (id, applied_at) VALUES ($1, $2::timestamptz)
       ON CONFLICT (id) DO NOTHING`,
      [migration.id, now],
    );
    applied.push(migration.id);
  }

  return { applied, skipped };
}
