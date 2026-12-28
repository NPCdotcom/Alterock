export type TenantKind = "production" | "debug";

export type CatalogEntityStatus = "active" | "disabled";

export type TenantRecord = {
  tenantId: string;
  displayName: string;
  kind: TenantKind;
  status: CatalogEntityStatus;
};

/** Whether files of the product may be read, passed to the AI and quoted. */
export type ProductSourceAccess = {
  allowed: boolean;
  /** May differ from the repository issues are sent to. */
  repository: string;
  /** Folders end with "/". */
  paths: string[];
  /** Who gave the permission. */
  permission: string;
  setBy: string;
  setAt: string;
};

export type ProductRecord = {
  productId: string;
  /** Owning tenant (home). Product ids are unique within a catalog snapshot. */
  tenantId: string;
  displayName: string;
  status: CatalogEntityStatus;
  /** Optional GitHub transfer target override for this product home. */
  githubRepository?: string;
  /** Absent means no. Only `setProductSourceAccess` changes it. */
  sourceAccess?: ProductSourceAccess;
};

/** Tenant-scoped Backlog project allow entry (intake routing). */
export type BacklogProjectAllowRecord = {
  allowId: string;
  tenantId: string;
  spaceKey: string;
  projectKey: string;
  productIds: string[];
  /** Optional GitHub target override for this allow; else product/company default. */
  githubRepository?: string;
  status: CatalogEntityStatus;
};

export type CredentialKind =
  | "backlog_api_key"
  | "backlog_webhook_secret"
  | "github_pat"
  | "azure_openai_key";

/** Name reference into Key Vault — never the secret value. */
export type ConnectorCredentialRefRecord = {
  credentialRefId: string;
  tenantId: string;
  kind: CredentialKind;
  kvSecretName: string;
  status: CatalogEntityStatus;
};

export type TenantProductCatalogSnapshot = {
  catalogId: string;
  tenants: TenantRecord[];
  products: ProductRecord[];
  backlogProjectAllows: BacklogProjectAllowRecord[];
  connectorCredentialRefs: ConnectorCredentialRefRecord[];
  createdAt: string;
};

export type TenantProductCatalogRepository = {
  getCatalog(): Promise<TenantProductCatalogSnapshot | null>;
  createCatalog(input: {
    tenants: TenantRecord[];
    products: ProductRecord[];
    backlogProjectAllows?: BacklogProjectAllowRecord[];
    connectorCredentialRefs?: ConnectorCredentialRefRecord[];
    now: string;
  }): Promise<TenantProductCatalogSnapshot>;
  /** Insert or replace a tenant in the active catalog snapshot. */
  upsertTenant(input: {
    tenant: TenantRecord;
    now: string;
  }): Promise<TenantProductCatalogSnapshot>;
  /** Insert or replace a product. Its source access is left as it is. */
  upsertProduct(input: {
    product: ProductRecord;
    now: string;
  }): Promise<TenantProductCatalogSnapshot>;
  /** False when the tenant has no such product. */
  setProductSourceAccess(input: {
    tenantId: string;
    productId: string;
    access: ProductSourceAccess;
  }): Promise<boolean>;
  upsertBacklogProjectAllow(input: {
    allow: BacklogProjectAllowRecord;
    now: string;
  }): Promise<TenantProductCatalogSnapshot>;
  upsertConnectorCredentialRef(input: {
    credentialRef: ConnectorCredentialRefRecord;
    now: string;
  }): Promise<TenantProductCatalogSnapshot>;
};

export type CatalogScope = {
  tenantId: string;
  productId?: string;
  tenant: TenantRecord;
  product?: ProductRecord;
};
