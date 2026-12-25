import {
  InMemoryIntakeRepository,
  type IntakeRepository,
  type IntakeWorkerRepository,
} from "@alterock/domain";
import type { Pool } from "pg";
import { getSharedPool } from "./shared-pool.js";
import { applyIntakeMigrations } from "./migrate-intake-schema.js";
import { PostgresIntakeRepository } from "./postgres-intake-repository.js";

export type IntakeRepositoryMode = "memory" | "postgres";

export type IntakeStore = IntakeRepository & IntakeWorkerRepository;

export async function createIntakeRepository(input?: {
  databaseUrl?: string;
  /** Test / advanced: use an existing pool instead of DATABASE_URL. */
  pool?: Pool;
}): Promise<{ mode: IntakeRepositoryMode; repository: IntakeStore; pool?: Pool }> {
  if (input?.pool) {
    await applyIntakeMigrations(input.pool);
    return {
      mode: "postgres",
      repository: new PostgresIntakeRepository(input.pool),
      pool: input.pool,
    };
  }

  const databaseUrl = input?.databaseUrl ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    return {
      mode: "memory",
      repository: new InMemoryIntakeRepository(),
    };
  }

  const pool = getSharedPool(databaseUrl);
  await applyIntakeMigrations(pool);
  return {
    mode: "postgres",
    repository: new PostgresIntakeRepository(pool),
    pool,
  };
}
