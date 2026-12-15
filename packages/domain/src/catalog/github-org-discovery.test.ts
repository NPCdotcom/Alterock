import assert from "node:assert/strict";
import test from "node:test";
import { ensureTenantProductCatalog } from "./ensure-tenant-product-catalog.js";
import {
  bindProductGitHubRepository,
  discoverGitHubOrgRepositories,
  type GitHubOrgRepositoryLister,
} from "./github-org-discovery.js";
import { InMemoryTenantProductCatalogRepository } from "./in-memory-catalog-repository.js";

test("discoverGitHubOrgRepositories filters via lister query", async () => {
  const lister: GitHubOrgRepositoryLister = {
    async listOrgRepositories(input) {
      assert.equal(input.org, "NPCdotcom");
      return [
        {
          fullName: "NPCdotcom/Sikuttar",
          name: "Sikuttar",
          private: true,
          description: "debug",
          htmlUrl: "https://github.com/NPCdotcom/Sikuttar",
        },
        {
          fullName: "NPCdotcom/Alterock",
          name: "Alterock",
          private: false,
          description: null,
          htmlUrl: "https://github.com/NPCdotcom/Alterock",
        },
      ].filter((repo) =>
        input.query
          ? repo.name.toLowerCase().includes(input.query.toLowerCase())
          : true,
      );
    },
  };

  const all = await discoverGitHubOrgRepositories({
    org: "@NPCdotcom",
    lister,
  });
  assert.equal(all.kind, "ok");
  if (all.kind === "ok") {
    assert.equal(all.repositories.length, 2);
  }

  const filtered = await discoverGitHubOrgRepositories({
    org: "NPCdotcom",
    query: "siku",
    lister,
  });
  assert.equal(filtered.kind, "ok");
  if (filtered.kind === "ok") {
    assert.deepEqual(
      filtered.repositories.map((repo) => repo.fullName),
      ["NPCdotcom/Sikuttar"],
    );
  }
});

test("bindProductGitHubRepository upserts githubRepository on product", async () => {
  const repository = new InMemoryTenantProductCatalogRepository();
  await ensureTenantProductCatalog({ repository });

  const bound = await bindProductGitHubRepository({
    repository,
    tenantId: "debug",
    productId: "sikuttar",
    githubRepository: "NPCdotcom/Sikuttar",
    actor: "user:test",
  });
  assert.equal(bound.kind, "bound");
  if (bound.kind === "bound") {
    assert.equal(bound.product.githubRepository, "NPCdotcom/Sikuttar");
  }
});

test("discover rejects empty org", async () => {
  const result = await discoverGitHubOrgRepositories({
    org: "  ",
    lister: { async listOrgRepositories() { return []; } },
  });
  assert.equal(result.kind, "rejected");
});
