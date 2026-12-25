import {
  InMemoryAnswerReflectionRepository,
  type AnswerReflectionRepository,
} from "@alterock/domain";
import type { Pool } from "pg";
import { getSharedPool } from "./shared-pool.js";
import { applyAnswerReflectionMigrations } from "./migrate-answer-reflection-schema.js";
import { PostgresAnswerReflectionRepository } from "./postgres-answer-reflection-repository.js";

export type AnswerReflectionStore = AnswerReflectionRepository;
export type AnswerReflectionRepositoryMode = "memory" | "postgres";

export async function createAnswerReflectionRepository(input?: {
  databaseUrl?: string;
  pool?: Pool;
}): Promise<{
  mode: AnswerReflectionRepositoryMode;
  repository: AnswerReflectionStore;
}> {
  if (input?.pool) {
    await applyAnswerReflectionMigrations(input.pool);
    return {
      mode: "postgres",
      repository: new PostgresAnswerReflectionRepository(input.pool),
    };
  }
  const databaseUrl = input?.databaseUrl ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    return {
      mode: "memory",
      repository: new InMemoryAnswerReflectionRepository(),
    };
  }
  const pool = getSharedPool(databaseUrl);
  await applyAnswerReflectionMigrations(pool);
  return {
    mode: "postgres",
    repository: new PostgresAnswerReflectionRepository(pool),
  };
}
