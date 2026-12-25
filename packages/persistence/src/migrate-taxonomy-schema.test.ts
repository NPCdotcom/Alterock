import assert from "node:assert/strict";
import test from "node:test";
import { newDb } from "pg-mem";
import { applyTaxonomyMigrations } from "./migrate-taxonomy-schema.js";

test("taxonomy migration creates versions and labels tables", async () => {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();

  const first = await applyTaxonomyMigrations(pool, "2026-12-10T00:00:00.000Z");
  const second = await applyTaxonomyMigrations(pool, "2026-12-10T00:01:00.000Z");

  assert.deepEqual(first.applied, [
    "2026-12-10-ensure-taxonomy-tables",
    "2026-12-10-ensure-taxonomy-labels-merged-into-key",
    "2026-12-25-ensure-taxonomy-proposals",
  ]);
  assert.deepEqual(second.applied, []);
  assert.deepEqual(second.skipped, [
    "2026-12-10-ensure-taxonomy-tables",
    "2026-12-10-ensure-taxonomy-labels-merged-into-key",
    "2026-12-25-ensure-taxonomy-proposals",
  ]);

  const versions = await pool.query(`SELECT 1 FROM taxonomy_versions LIMIT 1`);
  const labels = await pool.query(
    `SELECT merged_into_key FROM taxonomy_labels LIMIT 0`,
  );
  assert.equal(versions.rowCount, 0);
  assert.ok(labels);
});
