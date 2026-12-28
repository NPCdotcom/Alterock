import {
  InMemoryLabelDocumentRepository,
  type KnowledgeDocumentRepository,
  type LabelDocumentRepository,
} from "@alterock/domain";
import type { Pool } from "pg";
import { LABEL_DOCUMENT_SCHEMA_SQL } from "./label-document-schema.js";
import { applyKnowledgeDocumentMigrations } from "./migrate-knowledge-document-schema.js";
import { PostgresLabelDocumentRepository } from "./postgres-label-document-repository.js";
import { retryMigration } from "./retry-migration.js";
import { getSharedPool } from "./shared-pool.js";

export async function createLabelDocumentRepository(input: {
  /** Search reads from here; without a database, publishing writes to it. */
  documents: KnowledgeDocumentRepository;
  databaseUrl?: string;
  pool?: Pool;
}): Promise<LabelDocumentRepository> {
  const databaseUrl = input.databaseUrl ?? process.env.DATABASE_URL;
  const pool = input.pool ?? (databaseUrl ? getSharedPool(databaseUrl) : null);
  if (!pool) {
    return new InMemoryLabelDocumentRepository(input.documents);
  }
  await applyKnowledgeDocumentMigrations(pool);
  // Every statement is "if not exists", so running it again changes nothing.
  await retryMigration(() => pool.query(LABEL_DOCUMENT_SCHEMA_SQL));
  return new PostgresLabelDocumentRepository(pool);
}
