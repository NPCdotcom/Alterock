import assert from "node:assert/strict";
import test from "node:test";
import {
  ensureTenantProductCatalog,
  listCatalogProducts,
  listCatalogTenants,
} from "./ensure-tenant-product-catalog.js";
import { InMemoryTenantProductCatalogRepository } from "./in-memory-catalog-repository.js";
import { resolveCatalogScope } from "./resolve-catalog-scope.js";
import {
  DEFAULT_PRODUCT_SEED,
  DEFAULT_TENANT_SEED,
} from "./seed-default-catalog.js";

test("AC1 Ensure creates seed catalog with alterbooth, debug, sikuttar", async () => {
  const repository = new InMemoryTenantProductCatalogRepository();
  const result = await ensureTenantProductCatalog({
    repository,
    now: "2026-12-10T00:00:00.000Z",
  });
  assert.equal(result.kind, "created");
  assert.equal(result.catalog.tenants.length, DEFAULT_TENANT_SEED.length);
  assert.equal(result.catalog.products.length, DEFAULT_PRODUCT_SEED.length);
  assert.ok(result.catalog.tenants.some((t) => t.tenantId === "alterbooth"));
  assert.ok(result.catalog.tenants.some((t) => t.tenantId === "debug"));
  assert.ok(
    result.catalog.products.some(
      (p) => p.productId === "sikuttar" && p.tenantId === "debug",
    ),
  );
  assert.equal(
    result.catalog.products.find((p) => p.productId === "sikuttar")
      ?.githubRepository,
    "NPCdotcom/Sikuttar",
  );
});

test("AC2 Ensure is idempotent", async () => {
  const repository = new InMemoryTenantProductCatalogRepository();
  const first = await ensureTenantProductCatalog({ repository });
  const second = await ensureTenantProductCatalog({ repository });
  assert.equal(first.kind, "created");
  assert.equal(second.kind, "existing");
  assert.equal(second.catalog.catalogId, first.catalog.catalogId);
  assert.equal(second.catalog.tenants.length, first.catalog.tenants.length);
  assert.equal(second.catalog.products.length, first.catalog.products.length);
});

test("AC3 ListTenants and ListProducts filter by tenant", async () => {
  const repository = new InMemoryTenantProductCatalogRepository();
  await ensureTenantProductCatalog({ repository });

  const tenants = await listCatalogTenants({ repository });
  assert.ok(tenants.length >= 2);
  assert.ok(tenants.every((t) => t.status === "active"));

  const debugProducts = await listCatalogProducts({
    repository,
    tenantId: "debug",
  });
  assert.equal(debugProducts.length, 1);
  assert.equal(debugProducts[0]?.productId, "sikuttar");

  const alterboothProducts = await listCatalogProducts({
    repository,
    tenantId: "alterbooth",
  });
  assert.equal(alterboothProducts.length, 0);
});

test("AC4 ResolveCatalogScope accepts known scope and rejects unknown", async () => {
  const repository = new InMemoryTenantProductCatalogRepository();
  await ensureTenantProductCatalog({ repository });

  const okTenant = await resolveCatalogScope({
    repository,
    tenantId: "debug",
  });
  assert.equal(okTenant.kind, "ok");
  if (okTenant.kind === "ok") {
    assert.equal(okTenant.scope.tenantId, "debug");
    assert.equal(okTenant.scope.productId, undefined);
  }

  const okProduct = await resolveCatalogScope({
    repository,
    tenantId: "debug",
    productId: "sikuttar",
  });
  assert.equal(okProduct.kind, "ok");
  if (okProduct.kind === "ok") {
    assert.equal(okProduct.scope.product?.githubRepository, "NPCdotcom/Sikuttar");
  }

  const badTenant = await resolveCatalogScope({
    repository,
    tenantId: "missing",
  });
  assert.equal(badTenant.kind, "rejected");

  const badProduct = await resolveCatalogScope({
    repository,
    tenantId: "debug",
    productId: "nope",
  });
  assert.equal(badProduct.kind, "rejected");

  const crossTenant = await resolveCatalogScope({
    repository,
    tenantId: "alterbooth",
    productId: "sikuttar",
  });
  assert.equal(crossTenant.kind, "rejected");
});
