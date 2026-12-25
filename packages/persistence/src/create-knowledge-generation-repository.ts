import {
  InMemoryKnowledgeGenerationRepository,
  type KnowledgeGenerationRepository,
} from "@alterock/domain";
import type { Pool } from "pg";
import { getSharedPool } from "./shared-pool.js";
import { applyKnowledgeGenerationMigrations } from "./migrate-knowledge-generation-schema.js";
import { PostgresKnowledgeGenerationRepository } from "./postgres-knowledge-generation-repository.js";

export type KnowledgeGenerationStore = KnowledgeGenerationRepository;
export type KnowledgeGenerationRepositoryMode = "memory" | "postgres";

export async function createKnowledgeGenerationRepository(input?: {
  databaseUrl?: string;
  pool?: Pool;
}): Promise<{
  mode: KnowledgeGenerationRepositoryMode;
  repository: KnowledgeGenerationStore;
}> {
  if (input?.pool) {
    await applyKnowledgeGenerationMigrations(input.pool);
    return {
      mode: "postgres",
      repository: new PostgresKnowledgeGenerationRepository(input.pool),
    };
  }
  const databaseUrl = input?.databaseUrl ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    return {
      mode: "memory",
      repository: new InMemoryKnowledgeGenerationRepository(),
    };
  }
  const pool = getSharedPool(databaseUrl);
  await applyKnowledgeGenerationMigrations(pool);
  return {
    mode: "postgres",
    repository: new PostgresKnowledgeGenerationRepository(pool),
  };
}
