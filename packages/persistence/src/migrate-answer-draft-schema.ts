import type { Pool, PoolClient } from "pg";
import {
  ANSWER_DRAFT_SCHEMA_SQL,
  REVIEW_COMMENT_SCHEMA_SQL,
} from "./answer-draft-schema.js";

export type AnswerDraftMigrationId =
  | "2026-12-10-ensure-answer-drafts-table"
  | "2026-12-12-answer-draft-composer-provenance"
  | "2026-12-25-answer-review-comments";

export type AnswerDraftMigration = {
  id: AnswerDraftMigrationId;
  up: (client: Pool | PoolClient) => Promise<void>;
};

export type ApplyAnswerDraftMigrationsResult = {
  applied: AnswerDraftMigrationId[];
  skipped: AnswerDraftMigrationId[];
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

async function ensureAnswerDraftsTable(client: Pool | PoolClient): Promise<void> {
  if (await tableExists(client, "answer_drafts")) {
    return;
  }
  await client.query(ANSWER_DRAFT_SCHEMA_SQL);
}

async function listColumns(
  client: Pool | PoolClient,
  tableName: string,
): Promise<Set<string>> {
  const result = await client.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns WHERE table_name = $1`,
    [tableName],
  );
  return new Set(result.rows.map((row) => row.column_name));
}

async function ensureComposerProvenanceColumns(
  client: Pool | PoolClient,
): Promise<void> {
  if (!(await tableExists(client, "answer_drafts"))) {
    await client.query(ANSWER_DRAFT_SCHEMA_SQL);
    return;
  }
  const columns = await listColumns(client, "answer_drafts");
  if (!columns.has("composer_mode")) {
    await client.query(`ALTER TABLE answer_drafts ADD COLUMN composer_mode TEXT`);
  }
  if (!columns.has("prompt_version")) {
    await client.query(`ALTER TABLE answer_drafts ADD COLUMN prompt_version TEXT`);
  }
  if (!columns.has("model_deployment")) {
    await client.query(
      `ALTER TABLE answer_drafts ADD COLUMN model_deployment TEXT`,
    );
  }
}

export const ANSWER_DRAFT_MIGRATIONS: AnswerDraftMigration[] = [
  {
    id: "2026-12-10-ensure-answer-drafts-table",
    up: ensureAnswerDraftsTable,
  },
  {
    id: "2026-12-12-answer-draft-composer-provenance",
    up: ensureComposerProvenanceColumns,
  },
  {
    id: "2026-12-25-answer-review-comments",
    up: (client) =>
      ensureTable(client, "answer_review_comments", REVIEW_COMMENT_SCHEMA_SQL),
  },
];

export async function applyAnswerDraftMigrations(
  client: Pool | PoolClient,
  now: string = new Date().toISOString(),
): Promise<ApplyAnswerDraftMigrationsResult> {
  await ensureTable(client, "schema_migrations", SCHEMA_MIGRATIONS_SQL);
  const applied: AnswerDraftMigrationId[] = [];
  const skipped: AnswerDraftMigrationId[] = [];
  for (const migration of ANSWER_DRAFT_MIGRATIONS) {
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
      `INSERT INTO schema_migrations (id, applied_at) VALUES ($1, $2::timestamptz)`,
      [migration.id, now],
    );
    applied.push(migration.id);
  }
  return { applied, skipped };
}
