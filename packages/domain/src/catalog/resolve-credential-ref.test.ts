import assert from "node:assert/strict";
import test from "node:test";
import { ensureTenantProductCatalog } from "./ensure-tenant-product-catalog.js";
import { InMemoryTenantProductCatalogRepository } from "./in-memory-catalog-repository.js";
import {
  EnvSecretValueLoader,
  loadConnectorSecret,
  secretEnvCandidates,
} from "./resolve-credential-ref.js";

test("secretEnvCandidates tries underscore and hyphen aliases", () => {
  assert.deepEqual(secretEnvCandidates("BACKLOG-API-KEY"), [
    "BACKLOG-API-KEY",
    "BACKLOG_API_KEY",
  ]);
  assert.deepEqual(secretEnvCandidates("BACKLOG_API_KEY"), [
    "BACKLOG_API_KEY",
    "BACKLOG-API-KEY",
  ]);
});

test("EnvSecretValueLoader resolves hyphen KV name from underscore env", async () => {
  const loader = new EnvSecretValueLoader({
    BACKLOG_API_KEY: "key-from-underscore",
  });
  assert.equal(await loader.getSecret("BACKLOG-API-KEY"), "key-from-underscore");
});

test("loadConnectorSecret resolves KV name via env map", async () => {
  const repository = new InMemoryTenantProductCatalogRepository();
  await ensureTenantProductCatalog({ repository });
  await repository.upsertConnectorCredentialRef({
    credentialRef: {
      credentialRefId: "debug:github_pat",
      tenantId: "debug",
      kind: "github_pat",
      kvSecretName: "github-pat-debug",
      status: "active",
    },
    now: "2026-12-12T00:00:00.000Z",
  });

  const loaded = await loadConnectorSecret({
    repository,
    tenantId: "debug",
    kind: "github_pat",
    secrets: new EnvSecretValueLoader({
      "SECRET__github-pat-debug": "ghp_test",
    }),
  });
  assert.equal(loaded.kind, "loaded");
  if (loaded.kind === "loaded") {
    assert.equal(loaded.value, "ghp_test");
  }
});
