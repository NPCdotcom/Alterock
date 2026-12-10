import {
  InMemoryAuditRepository,
  type AuditRepository,
} from "@alterock/domain";
import { Pool } from "pg";
import { applyAuditMigrations } from "./migrate-audit-schema.js";
import { PostgresAuditRepository } from "./postgres-audit-repository.js";

export type AuditStore = AuditRepository;
export type AuditRepositoryMode = "memory" | "postgres";

export async function createAuditRepository(input?: {
  databaseUrl?: string;
  pool?: Pool;
}): Promise<{
  mode: AuditRepositoryMode;
  repository: AuditStore;
}> {
  if (input?.pool) {
    await applyAuditMigrations(input.pool);
    return {
      mode: "postgres",
      repository: new PostgresAuditRepository(input.pool),
    };
  }
  const databaseUrl = input?.databaseUrl ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    return {
      mode: "memory",
      repository: new InMemoryAuditRepository(),
    };
  }
  const pool = new Pool({ connectionString: databaseUrl });
  await applyAuditMigrations(pool);
  return {
    mode: "postgres",
    repository: new PostgresAuditRepository(pool),
  };
}
