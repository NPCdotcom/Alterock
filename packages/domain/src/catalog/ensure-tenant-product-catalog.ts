import {
  backlogAllowSeedFromEnv,
  DEFAULT_PRODUCT_SEED,
  DEFAULT_TENANT_SEED,
} from "./seed-default-catalog.js";
import type {
  BacklogProjectAllowRecord,
  ConnectorCredentialRefRecord,
  ProductRecord,
  TenantProductCatalogRepository,
  TenantProductCatalogSnapshot,
  TenantRecord,
} from "./types.js";

export type EnsureTenantProductCatalogResult =
  | { kind: "created"; catalog: TenantProductCatalogSnapshot }
  | { kind: "existing"; catalog: TenantProductCatalogSnapshot };

export async function ensureTenantProductCatalog(input: {
  repository: TenantProductCatalogRepository;
  tenants?: TenantRecord[];
  products?: ProductRecord[];
  backlogProjectAllows?: BacklogProjectAllowRecord[];
  connectorCredentialRefs?: ConnectorCredentialRefRecord[];
  now?: string;
}): Promise<EnsureTenantProductCatalogResult> {
  const existing = await input.repository.getCatalog();
  if (existing) {
    return { kind: "existing", catalog: existing };
  }

  const now = input.now ?? new Date().toISOString();
  const catalog = await input.repository.createCatalog({
    tenants: input.tenants ?? DEFAULT_TENANT_SEED,
    products: input.products ?? DEFAULT_PRODUCT_SEED,
    backlogProjectAllows:
      input.backlogProjectAllows ?? backlogAllowSeedFromEnv({}),
    connectorCredentialRefs: input.connectorCredentialRefs ?? [],
    now,
  });
  return { kind: "created", catalog };
}

export async function listCatalogTenants(input: {
  repository: Pick<TenantProductCatalogRepository, "getCatalog">;
  includeDisabled?: boolean;
}): Promise<TenantRecord[]> {
  const catalog = await input.repository.getCatalog();
  if (!catalog) {
    return [];
  }
  return catalog.tenants.filter(
    (tenant) => input.includeDisabled || tenant.status === "active",
  );
}

export async function listCatalogProducts(input: {
  repository: Pick<TenantProductCatalogRepository, "getCatalog">;
  tenantId?: string;
  includeDisabled?: boolean;
}): Promise<ProductRecord[]> {
  const catalog = await input.repository.getCatalog();
  if (!catalog) {
    return [];
  }
  return catalog.products.filter((product) => {
    if (!input.includeDisabled && product.status !== "active") {
      return false;
    }
    if (input.tenantId && product.tenantId !== input.tenantId) {
      return false;
    }
    return true;
  });
}
