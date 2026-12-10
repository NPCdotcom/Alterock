import { InMemoryTaxonomyRepository, type TaxonomyRepository } from "@alterock/domain";
import { Pool } from "pg";
import { applyTaxonomyMigrations } from "./migrate-taxonomy-schema.js";
import { PostgresTaxonomyRepository } from "./postgres-taxonomy-repository.js";

export type TaxonomyStore = TaxonomyRepository;

export type TaxonomyRepositoryMode = "memory" | "postgres";

export async function createTaxonomyRepository(input?: {
  databaseUrl?: string;
  pool?: Pool;
}): Promise<{ mode: TaxonomyRepositoryMode; repository: TaxonomyStore }> {
  if (input?.pool) {
    await applyTaxonomyMigrations(input.pool);
    return {
      mode: "postgres",
      repository: new PostgresTaxonomyRepository(input.pool),
    };
  }

  const databaseUrl = input?.databaseUrl ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    return {
      mode: "memory",
      repository: new InMemoryTaxonomyRepository(),
    };
  }

  const pool = new Pool({ connectionString: databaseUrl });
  await applyTaxonomyMigrations(pool);
  return {
    mode: "postgres",
    repository: new PostgresTaxonomyRepository(pool),
  };
}
