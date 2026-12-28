import assert from "node:assert/strict";
import test from "node:test";
import { ensureTenantProductCatalog } from "./ensure-tenant-product-catalog.js";
import { InMemoryTenantProductCatalogRepository } from "./in-memory-catalog-repository.js";
import {
  isPathCovered,
  productSourceOf,
  setProductSourceAccess,
} from "./product-source-access.js";
import { registerProduct } from "./register-product.js";

const home = { tenantId: "debug", homeId: "sikuttar" };

test("nothing may be read until a person allows it, and changing the product does not", async () => {
  const catalog = new InMemoryTenantProductCatalogRepository();
  await ensureTenantProductCatalog({ repository: catalog });
  assert.equal(await productSourceOf(catalog, home), null);

  const set = (change: object = {}) =>
    setProductSourceAccess({
      catalog,
      home,
      allowed: true,
      repository: "o/docs",
      paths: ["docs/", " README.md ", "docs/"],
      permission: "開発チーム",
      actor: "user:a",
      ...change,
    });
  for (const bad of [{ repository: "docs" }, { paths: [" "] }, { permission: " " }]) {
    assert.equal((await set(bad)).kind, "rejected");
  }
  assert.equal((await set({ home: { ...home, tenantId: "other" } })).kind, "not_found");
  assert.equal(await productSourceOf(catalog, home), null);

  assert.equal((await set()).kind, "saved");
  const source = { repository: "o/docs", paths: ["docs/", "README.md"] };
  assert.deepEqual(await productSourceOf(catalog, home), source);

  // Issues may go elsewhere; what may be read stays as it was allowed.
  await registerProduct({
    repository: catalog,
    tenantId: home.tenantId,
    productId: home.homeId,
    displayName: "Sikuttar",
    githubRepository: "o/issues",
    actor: "user:b",
  });
  assert.deepEqual(await productSourceOf(catalog, home), source);

  assert.equal((await set({ allowed: false })).kind, "saved");
  assert.equal(await productSourceOf(catalog, home), null);
});

test("a folder covers what is below it, a file only itself", () => {
  const paths = ["docs/", "README.md"];
  assert.ok(isPathCovered("docs/a/b.md", paths) && isPathCovered("docs/", paths));
  assert.ok(isPathCovered("README.md", paths));
  for (const path of ["docs", "docs-private/a.md", "README.md.bak", "src/docs/a.md"]) {
    assert.ok(!isPathCovered(path, paths), path);
  }
});
