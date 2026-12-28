import assert from "node:assert/strict";
import test from "node:test";
import {
  ensureTenantProductCatalog,
  productSourceOf,
  registerProduct,
  resolveIntakeRoutingFromCatalog,
  setProductSourceAccess,
} from "@alterock/domain";
import { newDb } from "pg-mem";
import { applyCatalogMigrations } from "./migrate-catalog-schema.js";
import { PostgresTenantProductCatalogRepository } from "./postgres-catalog-repository.js";

async function createRepo() {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  await applyCatalogMigrations(pool, "2026-12-12T00:00:00.000Z");
  return new PostgresTenantProductCatalogRepository(pool);
}

test("Postgres ensure catalog is idempotent and supports allow routing", async () => {
  const repository = await createRepo();
  const first = await ensureTenantProductCatalog({
    repository,
    now: "2026-12-12T00:00:00.000Z",
  });
  const second = await ensureTenantProductCatalog({
    repository,
    now: "2026-12-12T00:01:00.000Z",
  });
  assert.equal(first.kind, "created");
  assert.equal(second.kind, "existing");
  assert.ok(first.catalog.backlogProjectAllows.length >= 1);

  const routing = await resolveIntakeRoutingFromCatalog({
    repository,
    tenantId: "debug",
  });
  assert.equal(routing.kind, "resolved");
});

test("Postgres RegisterProduct and credential ref upsert persist", async () => {
  const repository = await createRepo();
  await ensureTenantProductCatalog({
    repository,
    now: "2026-12-12T00:00:00.000Z",
  });

  const registered = await registerProduct({
    repository,
    tenantId: "debug",
    productId: "sikuttar-extra",
    displayName: "Sikuttar Extra",
    githubRepository: "NPCdotcom/Sikuttar",
    actor: "service:alterock-operator",
    now: "2026-12-12T00:02:00.000Z",
  });
  assert.equal(registered.kind, "created");

  await repository.upsertConnectorCredentialRef({
    credentialRef: {
      credentialRefId: "debug:github_pat",
      tenantId: "debug",
      kind: "github_pat",
      kvSecretName: "github-pat-debug",
      status: "active",
    },
    now: "2026-12-12T00:03:00.000Z",
  });

  const catalog = await repository.getCatalog();
  assert.ok(catalog);
  assert.ok(
    catalog!.products.some((product) => product.productId === "sikuttar-extra"),
  );
  assert.ok(
    catalog!.connectorCredentialRefs.some(
      (ref) => ref.kvSecretName === "github-pat-debug",
    ),
  );
});

test("Postgres keeps what may be read when the product is registered again", async () => {
  const repository = await createRepo();
  await ensureTenantProductCatalog({ repository });
  const home = { tenantId: "debug", homeId: "sikuttar" };
  const set = (tenantId: string, allowed = true) =>
    setProductSourceAccess({
      catalog: repository,
      home: { ...home, tenantId },
      allowed,
      repository: "o/docs",
      paths: ["docs/"],
      permission: "開発チーム",
      actor: "user:a",
    });
  assert.equal(await productSourceOf(repository, home), null);
  assert.equal((await set("alterbooth")).kind, "not_found");
  assert.equal((await set("debug")).kind, "saved");
  await registerProduct({
    repository,
    tenantId: "debug",
    productId: "sikuttar",
    displayName: "Sikuttar",
    githubRepository: "o/issues",
    actor: "user:b",
  });
  assert.deepEqual(await productSourceOf(repository, home), {
    repository: "o/docs",
    paths: ["docs/"],
  });
  assert.equal((await set("debug", false)).kind, "saved");
  assert.equal(await productSourceOf(repository, home), null);
});
