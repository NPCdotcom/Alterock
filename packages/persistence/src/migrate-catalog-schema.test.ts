import assert from "node:assert/strict";
import test from "node:test";
import { newDb } from "pg-mem";
import { applyCatalogMigrations } from "./migrate-catalog-schema.js";

test("catalog migration creates tenant/product/allow/credential tables", async () => {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();

  const ids = ["2026-12-12-ensure-catalog-tables", "2026-12-28-product-source-access"];
  const first = await applyCatalogMigrations(pool, "2026-12-12T00:00:00.000Z");
  const second = await applyCatalogMigrations(pool, "2026-12-12T00:01:00.000Z");

  assert.deepEqual(first.applied, ids);
  assert.deepEqual(second.applied, []);
  assert.deepEqual(second.skipped, ids);

  const tenants = await pool.query(`SELECT 1 FROM catalog_tenants LIMIT 1`);
  const allows = await pool.query(
    `SELECT product_ids FROM catalog_backlog_project_allows LIMIT 0`,
  );
  const creds = await pool.query(
    `SELECT kv_secret_name FROM catalog_connector_credential_refs LIMIT 0`,
  );
  assert.equal(tenants.rowCount, 0);
  assert.ok(allows);
  assert.ok(creds);
});
