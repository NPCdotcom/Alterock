import { registerProduct } from "./register-product.js";
import type { ProductRecord, TenantProductCatalogRepository } from "./types.js";

export type GitHubOrgRepository = {
  fullName: string;
  name: string;
  private: boolean;
  description: string | null;
  htmlUrl: string;
};

export type GitHubOrgRepositoryLister = {
  listOrgRepositories(input: {
    org: string;
    query?: string;
    limit?: number;
  }): Promise<GitHubOrgRepository[]>;
};

export type DiscoverGitHubOrgRepositoriesResult =
  | { kind: "ok"; org: string; repositories: GitHubOrgRepository[] }
  | { kind: "rejected"; reason: string };

export async function discoverGitHubOrgRepositories(input: {
  org: string;
  query?: string;
  limit?: number;
  lister: GitHubOrgRepositoryLister;
}): Promise<DiscoverGitHubOrgRepositoriesResult> {
  const org = input.org.trim().replace(/^@/, "");
  if (!org) {
    return { kind: "rejected", reason: "org is required" };
  }
  if (!/^[A-Za-z0-9_.-]+$/.test(org)) {
    return { kind: "rejected", reason: "org must be a GitHub login/org slug" };
  }
  const limit = Math.min(Math.max(input.limit ?? 30, 1), 100);
  const repositories = await input.lister.listOrgRepositories({
    org,
    query: input.query?.trim() || undefined,
    limit,
  });
  return { kind: "ok", org, repositories };
}

export type BindProductGitHubRepositoryResult =
  | {
      kind: "bound";
      product: ProductRecord;
      actor: string;
    }
  | { kind: "rejected"; reason: string };

/** B-C: bind a discovered owner/repo onto an existing (or upserted) product. */
export async function bindProductGitHubRepository(input: {
  repository: TenantProductCatalogRepository;
  tenantId: string;
  productId: string;
  displayName?: string;
  githubRepository: string;
  actor: string;
  now?: string;
}): Promise<BindProductGitHubRepositoryResult> {
  const catalog = await input.repository.getCatalog();
  if (!catalog) {
    return { kind: "rejected", reason: "catalog is not initialized" };
  }
  const existing = catalog.products.find(
    (row) => row.productId === input.productId.trim().toLowerCase(),
  );
  const result = await registerProduct({
    repository: input.repository,
    tenantId: input.tenantId,
    productId: input.productId,
    displayName:
      input.displayName?.trim() ||
      existing?.displayName ||
      input.productId.trim(),
    githubRepository: input.githubRepository,
    actor: input.actor,
    now: input.now,
  });
  if (result.kind === "rejected") {
    return result;
  }
  return {
    kind: "bound",
    product: result.product,
    actor: result.actor,
  };
}
