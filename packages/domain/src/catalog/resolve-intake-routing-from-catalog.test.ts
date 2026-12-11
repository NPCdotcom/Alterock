import assert from "node:assert/strict";
import test from "node:test";
import { ensureTenantProductCatalog } from "./ensure-tenant-product-catalog.js";
import { InMemoryTenantProductCatalogRepository } from "./in-memory-catalog-repository.js";
import {
  buildIntakeRuntimeConfigFromCatalog,
  resolveIntakeRoutingFromCatalog,
} from "./resolve-intake-routing-from-catalog.js";
import { backlogAllowSeedFromEnv } from "./seed-default-catalog.js";

test("resolveIntakeRoutingFromCatalog uses seeded allows", async () => {
  const repository = new InMemoryTenantProductCatalogRepository();
  await ensureTenantProductCatalog({ repository });

  const result = await resolveIntakeRoutingFromCatalog({
    repository,
    tenantId: "debug",
  });
  assert.equal(result.kind, "resolved");
  if (result.kind !== "resolved") return;
  assert.equal(result.allowlist.length, 1);
  assert.equal(result.allowlist[0]?.spaceKey, "npcdotcom");
  assert.equal(result.allowlist[0]?.projectKey, "SIKUTTAR");
  assert.equal(
    result.companyGithubDefault.repository,
    "NPCdotcom/Sikuttar",
  );
});

test("buildIntakeRuntimeConfigFromCatalog wires webhook secret", async () => {
  const repository = new InMemoryTenantProductCatalogRepository();
  await ensureTenantProductCatalog({
    repository,
    backlogProjectAllows: backlogAllowSeedFromEnv({
      BACKLOG_SPACE_KEY: "ALTER",
      BACKLOG_PROJECT_KEY: "SUPPORT",
      TENANT_ID: "alterbooth",
      GITHUB_DEFAULT_REPOSITORY: "NPCdotcom/Alterock",
    }),
  });

  const built = await buildIntakeRuntimeConfigFromCatalog({
    repository,
    tenantId: "alterbooth",
    webhookSecret: "secret-x",
  });
  assert.equal(built.kind, "ok");
  if (built.kind !== "ok") return;
  assert.equal(built.config.webhookSecret, "secret-x");
  assert.equal(built.config.allowlist[0]?.spaceKey, "ALTER");
  assert.equal(built.config.allowlist[0]?.projectKey, "SUPPORT");
});

test("resolveIntakeRoutingFromCatalog rejects missing allows", async () => {
  const repository = new InMemoryTenantProductCatalogRepository();
  await ensureTenantProductCatalog({
    repository,
    backlogProjectAllows: [],
  });
  const result = await resolveIntakeRoutingFromCatalog({
    repository,
    tenantId: "debug",
  });
  assert.equal(result.kind, "rejected");
});
