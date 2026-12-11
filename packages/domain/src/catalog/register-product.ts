import type {
  CatalogEntityStatus,
  ProductRecord,
  TenantProductCatalogRepository,
} from "./types.js";

const PRODUCT_ID_PATTERN = /^[a-z][a-z0-9-]{1,63}$/;
const GITHUB_REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export type RegisterProductInput = {
  repository: TenantProductCatalogRepository;
  tenantId: string;
  productId: string;
  displayName: string;
  githubRepository?: string;
  status?: CatalogEntityStatus;
  actor: string;
  now?: string;
};

export type RegisterProductResult =
  | {
      kind: "created" | "updated";
      product: ProductRecord;
      actor: string;
    }
  | { kind: "rejected"; reason: string };

export async function registerProduct(
  input: RegisterProductInput,
): Promise<RegisterProductResult> {
  const actor = input.actor.trim();
  if (!actor) {
    return { kind: "rejected", reason: "actor is required" };
  }

  const tenantId = input.tenantId.trim();
  const productId = input.productId.trim().toLowerCase();
  const displayName = input.displayName.trim();
  const githubRepository = input.githubRepository?.trim() || undefined;

  if (!tenantId) {
    return { kind: "rejected", reason: "tenantId is required" };
  }
  if (!PRODUCT_ID_PATTERN.test(productId)) {
    return {
      kind: "rejected",
      reason: "productId must be lowercase slug (a-z, 0-9, hyphen)",
    };
  }
  if (!displayName) {
    return { kind: "rejected", reason: "displayName is required" };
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

  const existing = catalog.products.find((row) => row.productId === productId);
  if (existing && existing.tenantId !== tenantId) {
    return {
      kind: "rejected",
      reason: "productId already belongs to another tenant",
    };
  }

  const product: ProductRecord = {
    productId,
    tenantId,
    displayName,
    status: input.status ?? "active",
    ...(githubRepository ? { githubRepository } : {}),
  };

  const now = input.now ?? new Date().toISOString();
  await input.repository.upsertProduct({ product, now });

  return {
    kind: existing ? "updated" : "created",
    product,
    actor,
  };
}
