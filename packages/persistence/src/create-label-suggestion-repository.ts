import type { LabelSuggestionRepository } from "@alterock/domain";
import type { Pool } from "pg";
import { LABEL_SUGGESTION_TABLES } from "./label-suggestion-schema.js";
import { applyKnowledgeDocumentMigrations } from "./migrate-knowledge-document-schema.js";
import { PostgresLabelSuggestionRepository } from "./postgres-label-suggestion-repository.js";
import { retryMigration } from "./retry-migration.js";
import { getSharedPool } from "./shared-pool.js";

export async function applyLabelSuggestionMigrations(pool: Pool): Promise<void> {
  // The vectors refer to the documents.
  await applyKnowledgeDocumentMigrations(pool);
  await retryMigration(async () => {
    for (const [table, sql] of Object.entries(LABEL_SUGGESTION_TABLES)) {
      const found = await pool.query(
        `SELECT 1 FROM information_schema.tables WHERE table_name = $1`,
        [table],
      );
      if ((found.rowCount ?? 0) === 0) await pool.query(sql);
    }
  });
}

/** Made only when used, so that it can never keep the app from starting. */
export async function createLabelSuggestionRepository(
  { databaseUrl }: { databaseUrl: string },
): Promise<LabelSuggestionRepository> {
  const pool = getSharedPool(databaseUrl);
  await applyLabelSuggestionMigrations(pool);
  return new PostgresLabelSuggestionRepository(pool);
}
