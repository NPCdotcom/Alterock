import type { Pool, PoolClient } from "pg";
import { ANSWER_REFLECTION_SCHEMA_SQL } from "./answer-reflection-schema.js";
import { retryMigration } from "./retry-migration.js";

export type AnswerReflectionMigrationId =
  "2026-12-10-ensure-answer-reflections-table";

export type AnswerReflectionMigration = {
  id: AnswerReflectionMigrationId;
  up: (client: Pool | PoolClient) => Promise<void>;
};

export type ApplyAnswerReflectionMigrationsResult = {
  applied: AnswerReflectionMigrationId[];
  skipped: AnswerReflectionMigrationId[];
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
    `SELECT 1 FROM information_schema.tables WHERE table_name = $1`,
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

async function ensureAnswerReflectionsTable(
  client: Pool | PoolClient,
): Promise<void> {
  if (await tableExists(client, "answer_reflections")) {
    return;
  }
  await client.query(ANSWER_REFLECTION_SCHEMA_SQL);
}

export const ANSWER_REFLECTION_MIGRATIONS: AnswerReflectionMigration[] = [
  {
    id: "2026-12-10-ensure-answer-reflections-table",
    up: ensureAnswerReflectionsTable,
  },
];

export async function applyAnswerReflectionMigrations(
  client: Pool | PoolClient,
  now: string = new Date().toISOString(),
): Promise<ApplyAnswerReflectionMigrationsResult> {
  return retryMigration(() => applyOnce(client, now));
}

async function applyOnce(
  client: Pool | PoolClient,
  now: string,
): Promise<ApplyAnswerReflectionMigrationsResult> {
  await ensureTable(client, "schema_migrations", SCHEMA_MIGRATIONS_SQL);
  const applied: AnswerReflectionMigrationId[] = [];
  const skipped: AnswerReflectionMigrationId[] = [];
  for (const migration of ANSWER_REFLECTION_MIGRATIONS) {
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
