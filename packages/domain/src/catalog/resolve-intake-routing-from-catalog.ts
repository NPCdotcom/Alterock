import type {
  GithubTarget,
  IntakeRuntimeConfig,
  SourceRoutingEntry,
} from "../intake/types.js";
import type { TenantProductCatalogRepository } from "./types.js";

export type ResolveIntakeRoutingFromCatalogResult =
  | {
      kind: "resolved";
      tenantId: string;
      allowlist: SourceRoutingEntry[];
      companyGithubDefault: GithubTarget;
    }
  | { kind: "rejected"; reason: string };

/**
 * Build intake allowlist + github defaults from durable catalog (B3).
 * Env is not consulted here — bootstrap seed happens at catalog create.
 */
export async function resolveIntakeRoutingFromCatalog(input: {
  repository: TenantProductCatalogRepository;
  tenantId: string;
  companyGithubFallback?: string;
}): Promise<ResolveIntakeRoutingFromCatalogResult> {
  const catalog = await input.repository.getCatalog();
  if (!catalog) {
    return { kind: "rejected", reason: "catalog is not initialized" };
  }

  const tenant = catalog.tenants.find(
    (row) => row.tenantId === input.tenantId && row.status === "active",
  );
  if (!tenant) {
    return { kind: "rejected", reason: `tenant not found or disabled: ${input.tenantId}` };
  }

  const products = catalog.products.filter(
    (product) =>
      product.tenantId === input.tenantId && product.status === "active",
  );
  const productGithub = products.find((product) => product.githubRepository)
    ?.githubRepository;
  const companyGithubDefault: GithubTarget = {
    provider: "github",
    repository:
      productGithub ??
      input.companyGithubFallback ??
      "NPCdotcom/Alterock",
  };

  const allows = catalog.backlogProjectAllows.filter(
    (allow) => allow.tenantId === input.tenantId && allow.status === "active",
  );

  const allowlist: SourceRoutingEntry[] = allows.map((allow) => {
    const productIds =
      allow.productIds.length > 0
        ? allow.productIds
        : products.map((product) => product.productId);
    const githubTarget: GithubTarget = {
      provider: "github",
      repository: allow.githubRepository ?? companyGithubDefault.repository,
    };
    return {
      spaceKey: allow.spaceKey,
      projectKey: allow.projectKey,
      productIds,
      githubTarget,
    };
  });

  if (allowlist.length === 0) {
    return {
      kind: "rejected",
      reason: `no active backlog project allows for tenant: ${input.tenantId}`,
    };
  }

  return {
    kind: "resolved",
    tenantId: input.tenantId,
    allowlist,
    companyGithubDefault,
  };
}

export async function buildIntakeRuntimeConfigFromCatalog(input: {
  repository: TenantProductCatalogRepository;
  tenantId: string;
  webhookSecret: string;
  companyGithubFallback?: string;
}): Promise<
  | { kind: "ok"; config: IntakeRuntimeConfig }
  | { kind: "rejected"; reason: string }
> {
  const routing = await resolveIntakeRoutingFromCatalog({
    repository: input.repository,
    tenantId: input.tenantId,
    companyGithubFallback: input.companyGithubFallback,
  });
  if (routing.kind === "rejected") {
    return routing;
  }
  return {
    kind: "ok",
    config: {
      tenantId: routing.tenantId,
      webhookSecret: input.webhookSecret,
      allowlist: routing.allowlist,
      companyGithubDefault: routing.companyGithubDefault,
    },
  };
}
