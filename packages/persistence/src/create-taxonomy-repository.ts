import {
  InMemoryTaxonomyProposalRepository,
  InMemoryTaxonomyRepository,
  type TaxonomyProposalRepository,
  type TaxonomyRepository,
} from "@alterock/domain";
import type { Pool } from "pg";
import { getSharedPool } from "./shared-pool.js";
import { applyTaxonomyMigrations } from "./migrate-taxonomy-schema.js";
import { PostgresTaxonomyProposalRepository } from "./postgres-taxonomy-proposal-repository.js";
import { PostgresTaxonomyRepository } from "./postgres-taxonomy-repository.js";

export type TaxonomyStore = TaxonomyRepository;

export type TaxonomyRepositoryMode = "memory" | "postgres";

export async function createTaxonomyRepository(input?: {
  databaseUrl?: string;
  pool?: Pool;
}): Promise<{
  mode: TaxonomyRepositoryMode;
  repository: TaxonomyStore;
  proposals: TaxonomyProposalRepository;
}> {
  if (input?.pool) {
    await applyTaxonomyMigrations(input.pool);
    return {
      mode: "postgres",
      repository: new PostgresTaxonomyRepository(input.pool),
      proposals: new PostgresTaxonomyProposalRepository(input.pool),
    };
  }

  const databaseUrl = input?.databaseUrl ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    return {
      mode: "memory",
      repository: new InMemoryTaxonomyRepository(),
      proposals: new InMemoryTaxonomyProposalRepository(),
    };
  }

  const pool = getSharedPool(databaseUrl);
  await applyTaxonomyMigrations(pool);
  return {
    mode: "postgres",
    repository: new PostgresTaxonomyRepository(pool),
    proposals: new PostgresTaxonomyProposalRepository(pool),
  };
}
