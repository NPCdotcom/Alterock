import assert from "node:assert/strict";
import test from "node:test";
import { InMemoryTenantProductCatalogRepository } from "@alterock/domain";
import { handleGetCatalog, handleRegisterProduct } from "./catalog-handler.js";

test("AC5 GET catalog returns seeded tenants and sikuttar", async () => {
  const catalog = new InMemoryTenantProductCatalogRepository();
  const result = await handleGetCatalog({
    catalog,
    defaultTenantId: "alterbooth",
    now: "2026-12-10T12:00:00.000Z",
  });
  assert.equal(result.status, 200);
  if (result.status !== 200) {
    return;
  }
  assert.equal(result.body.defaultTenantId, "alterbooth");
  assert.ok(result.body.tenants.length >= 2);
  assert.ok(result.body.products.some((p) => p.productId === "sikuttar"));
});

test("AC5 GET catalog can filter products by tenantId", async () => {
  const catalog = new InMemoryTenantProductCatalogRepository();
  const result = await handleGetCatalog(
    {
      catalog,
      defaultTenantId: "alterbooth",
      now: "2026-12-10T12:00:00.000Z",
    },
    { tenantId: "debug" },
  );
  assert.equal(result.status, 200);
  if (result.status !== 200) {
    return;
  }
  assert.equal(result.body.products.length, 1);
  assert.equal(result.body.products[0]?.productId, "sikuttar");
});

test("GET catalog reads the stored catalog once", async () => {
  const catalog = new InMemoryTenantProductCatalogRepository();
  const deps = { catalog, defaultTenantId: "alterbooth" };
  await handleGetCatalog(deps);
  let reads = 0;
  const read = catalog.getCatalog.bind(catalog);
  catalog.getCatalog = async () => {
    reads += 1;
    return read();
  };
  const result = await handleGetCatalog(deps, { tenantId: "debug" });
  assert.equal(result.status, 200);
  assert.equal(reads, 1);
});

test("AC5 rejects unknown default tenant", async () => {
  const catalog = new InMemoryTenantProductCatalogRepository();
  const result = await handleGetCatalog({
    catalog,
    defaultTenantId: "missing",
    now: "2026-12-10T12:00:00.000Z",
  });
  assert.equal(result.status, 400);
});

test("POST register product defaults actor to C2 service operator", async () => {
  const catalog = new InMemoryTenantProductCatalogRepository();
  const result = await handleRegisterProduct(
    {
      catalog,
      defaultTenantId: "alterbooth",
      now: "2026-12-10T12:00:00.000Z",
    },
    {
      tenantId: "alterbooth",
      productId: "portal",
      displayName: "Portal",
      githubRepository: "NPCdotcom/Portal",
    },
  );
  assert.equal(result.status, 200);
  if (result.status !== 200) {
    return;
  }
  assert.equal(result.body.status, "created");
  assert.equal(result.body.actor, "service:alterock-operator");
  assert.equal(result.body.product.productId, "portal");
});
