import type {
  BacklogProjectAllowRecord,
  CatalogEntityStatus,
  TenantProductCatalogRepository,
} from "./types.js";

const GITHUB_REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export type RegisterBacklogAllowResult =
  | {
      kind: "created" | "updated";
      allow: BacklogProjectAllowRecord;
      actor: string;
    }
  | { kind: "rejected"; reason: string };

export async function registerBacklogProjectAllow(input: {
  repository: TenantProductCatalogRepository;
  tenantId: string;
  spaceKey: string;
  projectKey: string;
  productIds?: string[];
  githubRepository?: string;
  status?: CatalogEntityStatus;
  actor: string;
  now?: string;
}): Promise<RegisterBacklogAllowResult> {
  const actor = input.actor.trim();
  if (!actor) {
    return { kind: "rejected", reason: "actor is required" };
  }
  const tenantId = input.tenantId.trim();
  const spaceKey = input.spaceKey.trim();
  const projectKey = input.projectKey.trim();
  const githubRepository = input.githubRepository?.trim() || undefined;
  if (!tenantId || !spaceKey || !projectKey) {
    return {
      kind: "rejected",
      reason: "tenantId, spaceKey, and projectKey are required",
    };
  }
  if (githubRepository && !GITHUB_REPO_PATTERN.test(githubRepository)) {
    return {
      kind: "rejected",
      reason: "githubRepository must look like owner/repo",
    };
  }

  const catalog = await input.repository.getCatalog();
  if (!catalog) {
    return { kind: "rejected", reason: "catalog is not initialized" };
  }
  const tenant = catalog.tenants.find((row) => row.tenantId === tenantId);
  if (!tenant || tenant.status !== "active") {
    return { kind: "rejected", reason: "tenant is unknown or disabled" };
  }

  const allowId = `${tenantId}:${spaceKey}:${projectKey}`;
  const existing = catalog.backlogProjectAllows.find(
    (allow) => allow.allowId === allowId,
  );
  const allow: BacklogProjectAllowRecord = {
    allowId,
    tenantId,
    spaceKey,
    projectKey,
    productIds: [...(input.productIds ?? [])],
    status: input.status ?? "active",
    ...(githubRepository ? { githubRepository } : {}),
  };
  const now = input.now ?? new Date().toISOString();
  await input.repository.upsertBacklogProjectAllow({ allow, now });
  return {
    kind: existing ? "updated" : "created",
    allow,
    actor,
  };
}
