import {
  InMemoryTenantProductCatalogRepository,
  type TenantProductCatalogRepository,
} from "@alterock/domain";
import type { Pool } from "pg";
import { getSharedPool } from "./shared-pool.js";
import { applyCatalogMigrations } from "./migrate-catalog-schema.js";
import { PostgresTenantProductCatalogRepository } from "./postgres-catalog-repository.js";

export type CatalogStore = TenantProductCatalogRepository;

export type CatalogRepositoryMode = "memory" | "postgres";

export async function createCatalogRepository(input?: {
  databaseUrl?: string;
  pool?: Pool;
}): Promise<{ mode: CatalogRepositoryMode; repository: CatalogStore }> {
  if (input?.pool) {
    await applyCatalogMigrations(input.pool);
    return {
      mode: "postgres",
      repository: new PostgresTenantProductCatalogRepository(input.pool),
    };
  }

  const databaseUrl = input?.databaseUrl ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    return {
      mode: "memory",
      repository: new InMemoryTenantProductCatalogRepository(),
    };
  }

  const pool = getSharedPool(databaseUrl);
  await applyCatalogMigrations(pool);
  return {
    mode: "postgres",
    repository: new PostgresTenantProductCatalogRepository(pool),
  };
}
