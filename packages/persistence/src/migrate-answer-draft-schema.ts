import type { Pool, PoolClient } from "pg";
import {
  ANSWER_DRAFT_HISTORY_SCHEMA_SQL,
  ANSWER_DRAFT_SCHEMA_SQL,
  ANSWER_LESSON_DECISIONS_SCHEMA_SQL,
  ANSWER_LESSONS_SCHEMA_SQL,
  REVIEW_COMMENT_SCHEMA_SQL,
} from "./answer-draft-schema.js";
import { retryMigration } from "./retry-migration.js";

export type AnswerDraftMigrationId =
  | "2026-12-10-ensure-answer-drafts-table"
  | "2026-12-12-answer-draft-composer-provenance"
  | "2026-12-25-answer-review-comments"
  | "2026-12-28-answer-draft-history"
  | "2026-12-28-review-reasons"
  | "2026-12-28-answer-lessons"
  | "2026-12-28-added-lessons";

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

async function ensureReviewReasonColumns(
  client: Pool | PoolClient,
): Promise<void> {
  if (!(await listColumns(client, "answer_drafts")).has("decision_reason")) {
    await client.query(
      `ALTER TABLE answer_drafts ADD COLUMN IF NOT EXISTS decision_reason TEXT`,
    );
  }
  if (!(await listColumns(client, "answer_review_comments")).has("reason")) {
    await client.query(
      `ALTER TABLE answer_review_comments ADD COLUMN IF NOT EXISTS reason TEXT`,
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
  {
    id: "2026-12-28-answer-draft-history",
    up: (client) =>
      ensureTable(
        client,
        "answer_draft_history",
        ANSWER_DRAFT_HISTORY_SCHEMA_SQL,
      ),
  },
  {
    id: "2026-12-28-review-reasons",
    up: ensureReviewReasonColumns,
  },
  {
    id: "2026-12-28-added-lessons",
    up: (client) =>
      ensureTable(client, "answer_lessons", ANSWER_LESSONS_SCHEMA_SQL),
  },
  {
    id: "2026-12-28-answer-lessons",
    up: async (client) => {
      await ensureTable(
        client,
        "answer_lesson_decisions",
        ANSWER_LESSON_DECISIONS_SCHEMA_SQL,
      );
      if (!(await listColumns(client, "answer_drafts")).has("lesson_ids")) {
        await client.query(
          `ALTER TABLE answer_drafts ADD COLUMN IF NOT EXISTS lesson_ids JSONB`,
        );
      }
    },
  },
];

export async function applyAnswerDraftMigrations(
  client: Pool | PoolClient,
  now: string = new Date().toISOString(),
): Promise<ApplyAnswerDraftMigrationsResult> {
  return retryMigration(() => applyOnce(client, now));
}

async function applyOnce(
  client: Pool | PoolClient,
  now: string,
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
      `INSERT INTO schema_migrations (id, applied_at) VALUES ($1, $2::timestamptz)
       ON CONFLICT (id) DO NOTHING`,
      [migration.id, now],
    );
    applied.push(migration.id);
  }
  return { applied, skipped };
}
