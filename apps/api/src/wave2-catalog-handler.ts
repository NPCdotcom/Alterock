import {
  bindProductGitHubRepository,
  discoverGitHubOrgRepositories,
  exportCatalogSnapshot,
  importCatalogSnapshot,
  resolveActor,
  type GitHubOrgRepositoryLister,
  type TenantProductCatalogRepository,
} from "@alterock/domain";

export type Wave2CatalogHandlerDeps = {
  catalog: TenantProductCatalogRepository;
  defaultTenantId: string;
  defaultServiceActor?: string;
  githubLister: GitHubOrgRepositoryLister | null;
  now?: string;
};

type ErrorBody = { error: string; category: string; message: string };

export async function handleDiscoverGitHubOrgRepos(
  deps: Wave2CatalogHandlerDeps,
  query: { org?: string; q?: string; limit?: string },
): Promise<
  | {
      status: 200;
      body: {
        org: string;
        repositories: Array<{
          fullName: string;
          name: string;
          private: boolean;
          description: string | null;
          htmlUrl: string;
        }>;
      };
    }
  | { status: 400 | 503; body: ErrorBody }
> {
  if (!deps.githubLister) {
    return {
      status: 503,
      body: {
        error: "github_unavailable",
        category: "dependency",
        message: "GitHub token is not configured for org discovery",
      },
    };
  }
  const result = await discoverGitHubOrgRepositories({
    org: query.org ?? "",
    query: query.q,
    limit: query.limit ? Number(query.limit) : undefined,
    lister: deps.githubLister,
  });
  if (result.kind === "rejected") {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: result.reason,
      },
    };
  }
  return {
    status: 200,
    body: { org: result.org, repositories: result.repositories },
  };
}

export async function handleBindProductGitHubRepository(
  deps: Wave2CatalogHandlerDeps,
  rawBody: unknown,
): Promise<
  | {
      status: 200;
      body: {
        status: "bound";
        product: {
          productId: string;
          tenantId: string;
          displayName: string;
          githubRepository?: string;
        };
        actor: string;
      };
    }
  | { status: 400; body: ErrorBody }
> {
  if (!rawBody || typeof rawBody !== "object") {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: "body must be JSON object",
      },
    };
  }
  const body = rawBody as Record<string, unknown>;
  const actor = resolveActor({
    explicitActor: typeof body.actor === "string" ? body.actor : undefined,
    defaultServiceActor: deps.defaultServiceActor,
  });
  const result = await bindProductGitHubRepository({
    repository: deps.catalog,
    tenantId:
      typeof body.tenantId === "string" && body.tenantId.trim()
        ? body.tenantId
        : deps.defaultTenantId,
    productId: typeof body.productId === "string" ? body.productId : "",
    displayName:
      typeof body.displayName === "string" ? body.displayName : undefined,
    githubRepository:
      typeof body.githubRepository === "string" ? body.githubRepository : "",
    actor,
    now: deps.now,
  });
  if (result.kind === "rejected") {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: result.reason,
      },
    };
  }
  return {
    status: 200,
    body: {
      status: "bound",
      product: result.product,
      actor: result.actor,
    },
  };
}

export async function handleExportCatalogSnapshot(
  deps: Wave2CatalogHandlerDeps,
  query: { tenantId?: string },
): Promise<
  | { status: 200; body: unknown }
  | { status: 400; body: ErrorBody }
> {
  const result = await exportCatalogSnapshot({
    repository: deps.catalog,
    tenantId: query.tenantId,
    now: deps.now,
  });
  if (result.kind === "rejected") {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: result.reason,
      },
    };
  }
  return { status: 200, body: result.snapshot };
}

export async function handleImportCatalogSnapshot(
  deps: Wave2CatalogHandlerDeps,
  rawBody: unknown,
): Promise<
  | {
      status: 200;
      body: {
        status: "imported";
        tenants: number;
        products: number;
        allows: number;
        credentialRefs: number;
      };
    }
  | { status: 400; body: ErrorBody }
> {
  const result = await importCatalogSnapshot({
    repository: deps.catalog,
    snapshot: rawBody,
    now: deps.now,
  });
  if (result.kind === "rejected") {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: result.reason,
      },
    };
  }
  return {
    status: 200,
    body: {
      status: "imported",
      tenants: result.tenants,
      products: result.products,
      allows: result.allows,
      credentialRefs: result.credentialRefs,
    },
  };
}
