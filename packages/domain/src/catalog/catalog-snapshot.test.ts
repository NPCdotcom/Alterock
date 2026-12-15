import assert from "node:assert/strict";
import test from "node:test";
import {
  exportCatalogSnapshot,
  importCatalogSnapshot,
} from "./catalog-snapshot.js";
import { ensureTenantProductCatalog } from "./ensure-tenant-product-catalog.js";
import { InMemoryTenantProductCatalogRepository } from "./in-memory-catalog-repository.js";

test("export/import catalog snapshot round-trips debug tenant", async () => {
  const source = new InMemoryTenantProductCatalogRepository();
  await ensureTenantProductCatalog({ repository: source });

  const exported = await exportCatalogSnapshot({
    repository: source,
    tenantId: "debug",
    now: "2026-12-15T12:00:00.000Z",
  });
  assert.equal(exported.kind, "ok");
  if (exported.kind !== "ok") throw new Error("expected ok");
  assert.equal(exported.snapshot.schemaVersion, "CatalogSnapshot.v1");
  assert.ok(exported.snapshot.tenants.some((row) => row.tenantId === "debug"));

  const target = new InMemoryTenantProductCatalogRepository();
  await ensureTenantProductCatalog({ repository: target });
  const imported = await importCatalogSnapshot({
    repository: target,
    snapshot: exported.snapshot,
    now: "2026-12-15T12:01:00.000Z",
  });
  assert.equal(imported.kind, "imported");
  if (imported.kind === "imported") {
    assert.ok(imported.tenants >= 1);
    assert.ok(imported.products >= 1);
  }
});

test("export rejects unknown tenant", async () => {
  const repository = new InMemoryTenantProductCatalogRepository();
  await ensureTenantProductCatalog({ repository });
  const result = await exportCatalogSnapshot({
    repository,
    tenantId: "no-such-tenant",
  });
  assert.equal(result.kind, "rejected");
});
