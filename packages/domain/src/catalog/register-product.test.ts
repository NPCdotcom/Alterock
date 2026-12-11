import assert from "node:assert/strict";
import test from "node:test";
import { ensureTenantProductCatalog } from "./ensure-tenant-product-catalog.js";
import { InMemoryTenantProductCatalogRepository } from "./in-memory-catalog-repository.js";
import { registerProduct } from "./register-product.js";

test("RegisterProduct creates product under tenant with optional github", async () => {
  const repository = new InMemoryTenantProductCatalogRepository();
  await ensureTenantProductCatalog({ repository });

  const result = await registerProduct({
    repository,
    tenantId: "alterbooth",
    productId: "portal",
    displayName: "Customer Portal",
    githubRepository: "NPCdotcom/Portal",
    actor: "service:alterock-operator",
    now: "2026-12-10T12:00:00.000Z",
  });

  assert.equal(result.kind, "created");
  if (result.kind === "rejected") {
    return;
  }
  assert.equal(result.product.productId, "portal");
  assert.equal(result.product.tenantId, "alterbooth");
  assert.equal(result.product.githubRepository, "NPCdotcom/Portal");

  const catalog = await repository.getCatalog();
  assert.ok(catalog?.products.some((p) => p.productId === "portal"));
});

test("RegisterProduct rejects cross-tenant id collision and bad slug", async () => {
  const repository = new InMemoryTenantProductCatalogRepository();
  await ensureTenantProductCatalog({ repository });

  const collision = await registerProduct({
    repository,
    tenantId: "alterbooth",
    productId: "sikuttar",
    displayName: "Stolen",
    actor: "service:alterock-operator",
  });
  assert.equal(collision.kind, "rejected");

  const badSlug = await registerProduct({
    repository,
    tenantId: "debug",
    productId: "Bad Id",
    displayName: "Nope",
    actor: "service:alterock-operator",
  });
  assert.equal(badSlug.kind, "rejected");
});
