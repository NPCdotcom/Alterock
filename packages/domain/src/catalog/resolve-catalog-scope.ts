import type {
  CatalogScope,
  TenantProductCatalogRepository,
} from "./types.js";

export type ResolveCatalogScopeResult =
  | { kind: "ok"; scope: CatalogScope }
  | { kind: "rejected"; reason: string };

export async function resolveCatalogScope(input: {
  repository: Pick<TenantProductCatalogRepository, "getCatalog">;
  tenantId: string;
  productId?: string;
}): Promise<ResolveCatalogScopeResult> {
  const catalog = await input.repository.getCatalog();
  if (!catalog) {
    return { kind: "rejected", reason: "catalog is not initialized" };
  }

  const tenantId = input.tenantId.trim();
  if (!tenantId) {
    return { kind: "rejected", reason: "tenantId is required" };
  }

  const tenant = catalog.tenants.find(
    (entry) => entry.tenantId === tenantId && entry.status === "active",
  );
  if (!tenant) {
    return { kind: "rejected", reason: `unknown or disabled tenant: ${tenantId}` };
  }

  const productId = input.productId?.trim() || undefined;
  if (!productId) {
    return { kind: "ok", scope: { tenantId, tenant } };
  }

  const product = catalog.products.find(
    (entry) =>
      entry.productId === productId &&
      entry.tenantId === tenantId &&
      entry.status === "active",
  );
  if (!product) {
    return {
      kind: "rejected",
      reason: `unknown or disabled product: ${productId} for tenant ${tenantId}`,
    };
  }

  return {
    kind: "ok",
    scope: { tenantId, productId, tenant, product },
  };
}
