import type { Pool, PoolClient } from "pg";
import { TAXONOMY_PROPOSAL_SCHEMA_SQL, TAXONOMY_SCHEMA_SQL } from "./taxonomy-schema.js";
import { retryMigration } from "./retry-migration.js";

export type TaxonomyMigrationId =
  | "2026-12-10-ensure-taxonomy-tables"
  | "2026-12-10-ensure-taxonomy-labels-merged-into-key"
  | "2026-12-25-ensure-taxonomy-proposals";

export type TaxonomyMigration = {
  id: TaxonomyMigrationId;
  up: (client: Pool | PoolClient) => Promise<void>;
};

export type ApplyTaxonomyMigrationsResult = {
  applied: TaxonomyMigrationId[];
  skipped: TaxonomyMigrationId[];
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

async function ensureTaxonomyTables(client: Pool | PoolClient): Promise<void> {
  if (await tableExists(client, "taxonomy_versions")) {
    return;
  }
  await client.query(TAXONOMY_SCHEMA_SQL);
}

async function listColumns(
  client: Pool | PoolClient,
  tableName: string,
): Promise<Set<string>> {
  const result = await client.query<{ column_name: string }>(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_name = $1`,
    [tableName],
  );
  return new Set(result.rows.map((row) => row.column_name));
}

async function ensureTaxonomyLabelsMergedIntoKey(
  client: Pool | PoolClient,
): Promise<void> {
  if (!(await tableExists(client, "taxonomy_labels"))) {
    await client.query(TAXONOMY_SCHEMA_SQL);
    return;
  }
  const columns = await listColumns(client, "taxonomy_labels");
  if (!columns.has("merged_into_key")) {
    await client.query(
      `ALTER TABLE taxonomy_labels ADD COLUMN merged_into_key TEXT`,
    );
  }
}

export const TAXONOMY_MIGRATIONS: TaxonomyMigration[] = [
  {
    id: "2026-12-10-ensure-taxonomy-tables",
    up: ensureTaxonomyTables,
  },
  {
    id: "2026-12-10-ensure-taxonomy-labels-merged-into-key",
    up: ensureTaxonomyLabelsMergedIntoKey,
  },
  {
    id: "2026-12-25-ensure-taxonomy-proposals",
    up: async (client) => {
      await client.query(TAXONOMY_PROPOSAL_SCHEMA_SQL);
    },
  },
];

export async function applyTaxonomyMigrations(
  client: Pool | PoolClient,
  now: string = new Date().toISOString(),
): Promise<ApplyTaxonomyMigrationsResult> {
  return retryMigration(() => applyOnce(client, now));
}

async function applyOnce(
  client: Pool | PoolClient,
  now: string,
): Promise<ApplyTaxonomyMigrationsResult> {
  await ensureTable(client, "schema_migrations", SCHEMA_MIGRATIONS_SQL);

  const applied: TaxonomyMigrationId[] = [];
  const skipped: TaxonomyMigrationId[] = [];

  for (const migration of TAXONOMY_MIGRATIONS) {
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
