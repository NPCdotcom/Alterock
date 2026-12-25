import {
  InMemoryKnowledgeDocumentRepository,
  type KnowledgeDocumentRepository,
} from "@alterock/domain";
import type { Pool } from "pg";
import { getSharedPool } from "./shared-pool.js";
import { applyKnowledgeDocumentMigrations } from "./migrate-knowledge-document-schema.js";
import { PostgresKnowledgeDocumentRepository } from "./postgres-knowledge-document-repository.js";

export type KnowledgeDocumentStore = KnowledgeDocumentRepository;
export type KnowledgeDocumentRepositoryMode = "memory" | "postgres";

export async function createKnowledgeDocumentRepository(input?: {
  databaseUrl?: string;
  pool?: Pool;
}): Promise<{
  mode: KnowledgeDocumentRepositoryMode;
  repository: KnowledgeDocumentStore;
}> {
  if (input?.pool) {
    await applyKnowledgeDocumentMigrations(input.pool);
    return {
      mode: "postgres",
      repository: new PostgresKnowledgeDocumentRepository(input.pool),
    };
  }

  const databaseUrl = input?.databaseUrl ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    return {
      mode: "memory",
      repository: new InMemoryKnowledgeDocumentRepository(),
    };
  }

  const pool = getSharedPool(databaseUrl);
  await applyKnowledgeDocumentMigrations(pool);
  return {
    mode: "postgres",
    repository: new PostgresKnowledgeDocumentRepository(pool),
  };
}
