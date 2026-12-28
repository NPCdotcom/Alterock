import type { Pool, PoolClient } from "pg";
import { CATALOG_SCHEMA_SQL } from "./catalog-schema.js";
import { retryMigration } from "./retry-migration.js";

export type CatalogMigrationId =
  | "2026-12-12-ensure-catalog-tables"
  | "2026-12-28-product-source-access";

export type CatalogMigration = {
  id: CatalogMigrationId;
  up: (client: Pool | PoolClient) => Promise<void>;
};

export type ApplyCatalogMigrationsResult = {
  applied: CatalogMigrationId[];
  skipped: CatalogMigrationId[];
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

async function ensureCatalogTables(client: Pool | PoolClient): Promise<void> {
  if (await tableExists(client, "catalog_tenants")) {
    return;
  }
  await client.query(CATALOG_SCHEMA_SQL);
}

export const CATALOG_MIGRATIONS: CatalogMigration[] = [
  {
    id: "2026-12-12-ensure-catalog-tables",
    up: ensureCatalogTables,
  },
  {
    id: "2026-12-28-product-source-access",
    up: async (client) => {
      await client.query(
        `ALTER TABLE catalog_products ADD COLUMN IF NOT EXISTS source_access JSONB`,
      );
    },
  },
];

export async function applyCatalogMigrations(
  client: Pool | PoolClient,
  now: string = new Date().toISOString(),
): Promise<ApplyCatalogMigrationsResult> {
  return retryMigration(() => applyOnce(client, now));
}

async function applyOnce(
  client: Pool | PoolClient,
  now: string,
): Promise<ApplyCatalogMigrationsResult> {
  await ensureTable(client, "schema_migrations", SCHEMA_MIGRATIONS_SQL);

  const applied: CatalogMigrationId[] = [];
  const skipped: CatalogMigrationId[] = [];

  for (const migration of CATALOG_MIGRATIONS) {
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
