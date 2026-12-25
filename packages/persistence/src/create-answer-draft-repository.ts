import {
  InMemoryAnswerDraftRepository,
  type AnswerDraftRepository,
} from "@alterock/domain";
import type { Pool } from "pg";
import { getSharedPool } from "./shared-pool.js";
import { applyAnswerDraftMigrations } from "./migrate-answer-draft-schema.js";
import { PostgresAnswerDraftRepository } from "./postgres-answer-draft-repository.js";

export type AnswerDraftStore = AnswerDraftRepository;
export type AnswerDraftRepositoryMode = "memory" | "postgres";

export async function createAnswerDraftRepository(input?: {
  databaseUrl?: string;
  pool?: Pool;
}): Promise<{ mode: AnswerDraftRepositoryMode; repository: AnswerDraftStore }> {
  if (input?.pool) {
    await applyAnswerDraftMigrations(input.pool);
    return {
      mode: "postgres",
      repository: new PostgresAnswerDraftRepository(input.pool),
    };
  }
  const databaseUrl = input?.databaseUrl ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    return {
      mode: "memory",
      repository: new InMemoryAnswerDraftRepository(),
    };
  }
  const pool = getSharedPool(databaseUrl);
  await applyAnswerDraftMigrations(pool);
  return {
    mode: "postgres",
    repository: new PostgresAnswerDraftRepository(pool),
  };
}
