import type {
  BacklogProjectAllowRecord,
  ConnectorCredentialRefRecord,
  ProductRecord,
  ProductSourceAccess,
  TenantProductCatalogRepository,
  TenantProductCatalogSnapshot,
  TenantRecord,
} from "./types.js";

function cloneCatalog(
  catalog: TenantProductCatalogSnapshot,
): TenantProductCatalogSnapshot {
  return {
    ...catalog,
    tenants: catalog.tenants.map((tenant) => ({ ...tenant })),
    products: catalog.products.map((product) => ({ ...product })),
    backlogProjectAllows: catalog.backlogProjectAllows.map((allow) => ({
      ...allow,
      productIds: [...allow.productIds],
    })),
    connectorCredentialRefs: catalog.connectorCredentialRefs.map((ref) => ({
      ...ref,
    })),
  };
}

export class InMemoryTenantProductCatalogRepository
  implements TenantProductCatalogRepository
{
  private catalog: TenantProductCatalogSnapshot | null = null;

  async getCatalog(): Promise<TenantProductCatalogSnapshot | null> {
    return this.catalog ? cloneCatalog(this.catalog) : null;
  }

  async createCatalog(input: {
    tenants: TenantRecord[];
    products: ProductRecord[];
    backlogProjectAllows?: BacklogProjectAllowRecord[];
    connectorCredentialRefs?: ConnectorCredentialRefRecord[];
    now: string;
  }): Promise<TenantProductCatalogSnapshot> {
    this.catalog = {
      catalogId: `catalog-${input.now}`,
      tenants: input.tenants.map((tenant) => ({ ...tenant })),
      products: input.products.map((product) => ({ ...product })),
      backlogProjectAllows: (input.backlogProjectAllows ?? []).map((allow) => ({
        ...allow,
        productIds: [...allow.productIds],
      })),
      connectorCredentialRefs: (input.connectorCredentialRefs ?? []).map(
        (ref) => ({ ...ref }),
      ),
      createdAt: input.now,
    };
    return this.getCatalog() as Promise<TenantProductCatalogSnapshot>;
  }

  async upsertTenant(input: {
    tenant: TenantRecord;
    now: string;
  }): Promise<TenantProductCatalogSnapshot> {
    if (!this.catalog) {
      throw new Error("catalog does not exist");
    }
    const tenants = this.catalog.tenants.filter(
      (tenant) => tenant.tenantId !== input.tenant.tenantId,
    );
    tenants.push({ ...input.tenant });
    this.catalog = {
      ...this.catalog,
      catalogId: `catalog-${input.now}`,
      tenants,
    };
    return this.getCatalog() as Promise<TenantProductCatalogSnapshot>;
  }

  async upsertProduct(input: {
    product: ProductRecord;
    now: string;
  }): Promise<TenantProductCatalogSnapshot> {
    if (!this.catalog) {
      throw new Error("catalog does not exist");
    }
    const products = this.catalog.products.filter(
      (product) => product.productId !== input.product.productId,
    );
    const { sourceAccess } =
      this.catalog.products.find(
        (product) => product.productId === input.product.productId,
      ) ?? {};
    products.push({ ...input.product, sourceAccess });
    this.catalog = {
      ...this.catalog,
      catalogId: `catalog-${input.now}`,
      products,
    };
    return this.getCatalog() as Promise<TenantProductCatalogSnapshot>;
  }

  async setProductSourceAccess(input: {
    tenantId: string;
    productId: string;
    access: ProductSourceAccess;
  }): Promise<boolean> {
    const product = this.catalog?.products.find(
      (item) =>
        item.productId === input.productId && item.tenantId === input.tenantId,
    );
    if (!product) return false;
    product.sourceAccess = structuredClone(input.access);
    return true;
  }

  async upsertBacklogProjectAllow(input: {
    allow: BacklogProjectAllowRecord;
    now: string;
  }): Promise<TenantProductCatalogSnapshot> {
    if (!this.catalog) {
      throw new Error("catalog does not exist");
    }
    const backlogProjectAllows = this.catalog.backlogProjectAllows.filter(
      (allow) => allow.allowId !== input.allow.allowId,
    );
    backlogProjectAllows.push({
      ...input.allow,
      productIds: [...input.allow.productIds],
    });
    this.catalog = {
      ...this.catalog,
      catalogId: `catalog-${input.now}`,
      backlogProjectAllows,
    };
    return this.getCatalog() as Promise<TenantProductCatalogSnapshot>;
  }

  async upsertConnectorCredentialRef(input: {
    credentialRef: ConnectorCredentialRefRecord;
    now: string;
  }): Promise<TenantProductCatalogSnapshot> {
    if (!this.catalog) {
      throw new Error("catalog does not exist");
    }
    const connectorCredentialRefs = this.catalog.connectorCredentialRefs.filter(
      (ref) => ref.credentialRefId !== input.credentialRef.credentialRefId,
    );
    connectorCredentialRefs.push({ ...input.credentialRef });
    this.catalog = {
      ...this.catalog,
      catalogId: `catalog-${input.now}`,
      connectorCredentialRefs,
    };
    return this.getCatalog() as Promise<TenantProductCatalogSnapshot>;
  }
}
