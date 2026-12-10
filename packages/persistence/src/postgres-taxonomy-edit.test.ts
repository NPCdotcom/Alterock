import assert from "node:assert/strict";
import test from "node:test";
import {
  deprecateTaxonomyLabel,
  ensureTaxonomyCatalog,
  listActiveTaxonomyLabels,
  mergeTaxonomyLabels,
} from "@alterock/domain";
import { newDb } from "pg-mem";
import { applyTaxonomyMigrations } from "./migrate-taxonomy-schema.js";
import { PostgresTaxonomyRepository } from "./postgres-taxonomy-repository.js";

async function createRepo() {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  await applyTaxonomyMigrations(pool, "2026-12-10T00:00:00.000Z");
  return new PostgresTaxonomyRepository(pool);
}

const home = { tenantId: "alterbooth", homeId: "_company" };

test("Postgres deprecate/merge publish successor versions", async () => {
  const repository = await createRepo();
  await ensureTaxonomyCatalog({
    home,
    repository,
    now: "2026-12-10T00:00:00.000Z",
  });

  const deprecated = await deprecateTaxonomyLabel({
    home,
    labelKey: "severity.p1",
    repository,
    now: "2026-12-10T01:00:00.000Z",
  });
  assert.equal(deprecated.kind, "applied");
  if (deprecated.kind !== "applied") {
    return;
  }
  assert.equal(deprecated.catalog.version.version, 2);

  const merged = await mergeTaxonomyLabels({
    home,
    fromKey: "area.api",
    intoKey: "area.auth",
    repository,
    now: "2026-12-10T02:00:00.000Z",
  });
  assert.equal(merged.kind, "applied");
  if (merged.kind !== "applied") {
    return;
  }
  assert.equal(merged.catalog.version.version, 3);

  const active = await listActiveTaxonomyLabels({ home, repository });
  assert.ok(!active.some((label) => label.key === "severity.p1"));
  assert.ok(!active.some((label) => label.key === "area.api"));
  assert.ok(active.some((label) => label.key === "area.auth"));
});
