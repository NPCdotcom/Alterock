import type {
  BacklogProjectAllowRecord,
  ProductRecord,
  TenantRecord,
} from "./types.js";

/** Phase 0c seed — alterbooth + debug dummy + Sikuttar product home. */
export const DEFAULT_TENANT_SEED: TenantRecord[] = [
  {
    tenantId: "alterbooth",
    displayName: "Alterbooth",
    kind: "production",
    status: "active",
  },
  {
    tenantId: "debug",
    displayName: "Debug (dummy)",
    kind: "debug",
    status: "active",
  },
];

export const DEFAULT_PRODUCT_SEED: ProductRecord[] = [
  {
    productId: "sikuttar",
    tenantId: "debug",
    displayName: "Sikuttar",
    status: "active",
    githubRepository: "NPCdotcom/Sikuttar",
  },
];

/** Default allow for debug Sikuttar path. */
export const DEFAULT_BACKLOG_ALLOW_SEED: BacklogProjectAllowRecord[] = [
  {
    allowId: "debug:npcdotcom:SIKUTTAR",
    tenantId: "debug",
    spaceKey: "npcdotcom",
    projectKey: "SIKUTTAR",
    productIds: ["sikuttar"],
    githubRepository: "NPCdotcom/Sikuttar",
    status: "active",
  },
];

/**
 * Bootstrap allow rows from env (once at catalog create).
 * Always includes debug Sikuttar allow + one row for TENANT_ID (env or ALTER/SUPPORT defaults).
 */
export function backlogAllowSeedFromEnv(env: {
  BACKLOG_SPACE_KEY?: string;
  BACKLOG_PROJECT_KEY?: string;
  GITHUB_DEFAULT_REPOSITORY?: string;
  TENANT_ID?: string;
}): BacklogProjectAllowRecord[] {
  const tenantId = env.TENANT_ID?.trim() || "alterbooth";
  const spaceKey = env.BACKLOG_SPACE_KEY?.trim() || "ALTER";
  const projectKey = env.BACKLOG_PROJECT_KEY?.trim() || "SUPPORT";
  const githubRepository =
    env.GITHUB_DEFAULT_REPOSITORY?.trim() ||
    DEFAULT_PRODUCT_SEED.find((p) => p.tenantId === tenantId)?.githubRepository ||
    "NPCdotcom/Alterock";

  const productIds = DEFAULT_PRODUCT_SEED.filter(
    (product) => product.tenantId === tenantId,
  ).map((product) => product.productId);

  const primary: BacklogProjectAllowRecord = {
    allowId: `${tenantId}:${spaceKey}:${projectKey}`,
    tenantId,
    spaceKey,
    projectKey,
    productIds,
    githubRepository,
    status: "active",
  };

  const debugSeed = DEFAULT_BACKLOG_ALLOW_SEED.map((allow) => ({
    ...allow,
    productIds: [...allow.productIds],
  }));

  if (primary.allowId === debugSeed[0]?.allowId) {
    return [primary];
  }
  return [primary, ...debugSeed];
}
