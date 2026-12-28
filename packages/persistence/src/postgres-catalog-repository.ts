import type {
  BacklogProjectAllowRecord,
  CatalogEntityStatus,
  ConnectorCredentialRefRecord,
  CredentialKind,
  ProductRecord,
  ProductSourceAccess,
  TenantKind,
  TenantProductCatalogRepository,
  TenantProductCatalogSnapshot,
  TenantRecord,
} from "@alterock/domain";
import type { Pool, PoolClient } from "pg";

type Queryable = Pick<Pool, "query"> | Pick<PoolClient, "query">;

type MetaRow = { catalog_id: string; created_at: Date | string };
type TenantRow = {
  tenant_id: string;
  display_name: string;
  kind: TenantKind;
  status: CatalogEntityStatus;
};
type ProductRow = {
  product_id: string;
  tenant_id: string;
  display_name: string;
  status: CatalogEntityStatus;
  github_repository: string | null;
  source_access: ProductSourceAccess | string | null;
};
type AllowRow = {
  allow_id: string;
  tenant_id: string;
  space_key: string;
  project_key: string;
  product_ids: unknown;
  github_repository: string | null;
  status: CatalogEntityStatus;
};
type CredentialRow = {
  credential_ref_id: string;
  tenant_id: string;
  kind: CredentialKind;
  kv_secret_name: string;
  status: CatalogEntityStatus;
};

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function parseStringArray(value: unknown): string[] {
  const raw = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  return Array.isArray(raw) ? raw.map(String) : [];
}

export class PostgresTenantProductCatalogRepository
  implements TenantProductCatalogRepository
{
  constructor(private readonly pool: Pool) {}

  async getCatalog(): Promise<TenantProductCatalogSnapshot | null> {
    return this.#loadSnapshot();
  }

  async createCatalog(input: {
    tenants: TenantRecord[];
    products: ProductRecord[];
    backlogProjectAllows?: BacklogProjectAllowRecord[];
    connectorCredentialRefs?: ConnectorCredentialRefRecord[];
    now: string;
  }): Promise<TenantProductCatalogSnapshot> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query(
        `SELECT catalog_id FROM catalog_meta LIMIT 1`,
      );
      if (existing.rows.length > 0) {
        await client.query("ROLLBACK");
        const snapshot = await this.#loadSnapshot();
        if (snapshot) return snapshot;
        throw new Error("catalog disappeared while it was being read");
      }

      const catalogId = `catalog-${input.now}`;
      await client.query(
        `INSERT INTO catalog_meta (catalog_id, created_at) VALUES ($1, $2::timestamptz)`,
        [catalogId, input.now],
      );

      for (const tenant of input.tenants) {
        await client.query(
          `INSERT INTO catalog_tenants (tenant_id, display_name, kind, status)
           VALUES ($1, $2, $3, $4)`,
          [tenant.tenantId, tenant.displayName, tenant.kind, tenant.status],
        );
      }
      for (const product of input.products) {
        await client.query(
          `INSERT INTO catalog_products (
             product_id, tenant_id, display_name, status, github_repository
           ) VALUES ($1, $2, $3, $4, $5)`,
          [
            product.productId,
            product.tenantId,
            product.displayName,
            product.status,
            product.githubRepository ?? null,
          ],
        );
      }
      for (const allow of input.backlogProjectAllows ?? []) {
        await this.#insertAllow(client, allow);
      }
      for (const ref of input.connectorCredentialRefs ?? []) {
        await this.#insertCredentialRef(client, ref);
      }

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    const snapshot = await this.#loadSnapshot();
    if (!snapshot) {
      throw new Error("catalog create failed to persist");
    }
    return snapshot;
  }

  async upsertTenant(input: {
    tenant: TenantRecord;
    now: string;
  }): Promise<TenantProductCatalogSnapshot> {
    await this.pool.query(
      `INSERT INTO catalog_tenants (tenant_id, display_name, kind, status)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (tenant_id) DO UPDATE SET
         display_name = EXCLUDED.display_name,
         kind = EXCLUDED.kind,
         status = EXCLUDED.status`,
      [
        input.tenant.tenantId,
        input.tenant.displayName,
        input.tenant.kind,
        input.tenant.status,
      ],
    );
    await this.pool.query(`UPDATE catalog_meta SET catalog_id = $1`, [
      `catalog-${input.now}`,
    ]);
    const snapshot = await this.#loadSnapshot();
    if (!snapshot) {
      throw new Error("catalog does not exist");
    }
    return snapshot;
  }

  async upsertProduct(input: {
    product: ProductRecord;
    now: string;
  }): Promise<TenantProductCatalogSnapshot> {
    await this.pool.query(
      `INSERT INTO catalog_products (
         product_id, tenant_id, display_name, status, github_repository
       ) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (product_id) DO UPDATE SET
         tenant_id = EXCLUDED.tenant_id,
         display_name = EXCLUDED.display_name,
         status = EXCLUDED.status,
         github_repository = EXCLUDED.github_repository`,
      [
        input.product.productId,
        input.product.tenantId,
        input.product.displayName,
        input.product.status,
        input.product.githubRepository ?? null,
      ],
    );
    await this.pool.query(
      `UPDATE catalog_meta SET catalog_id = $1`,
      [`catalog-${input.now}`],
    );
    const snapshot = await this.#loadSnapshot();
    if (!snapshot) {
      throw new Error("catalog does not exist");
    }
    return snapshot;
  }

  async setProductSourceAccess(input: {
    tenantId: string;
    productId: string;
    access: ProductSourceAccess;
  }): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE catalog_products SET source_access = $3::jsonb
       WHERE product_id = $1 AND tenant_id = $2`,
      [input.productId, input.tenantId, JSON.stringify(input.access)],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async upsertBacklogProjectAllow(input: {
    allow: BacklogProjectAllowRecord;
    now: string;
  }): Promise<TenantProductCatalogSnapshot> {
    await this.pool.query(
      `INSERT INTO catalog_backlog_project_allows (
         allow_id, tenant_id, space_key, project_key,
         product_ids, github_repository, status
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
       ON CONFLICT (allow_id) DO UPDATE SET
         tenant_id = EXCLUDED.tenant_id,
         space_key = EXCLUDED.space_key,
         project_key = EXCLUDED.project_key,
         product_ids = EXCLUDED.product_ids,
         github_repository = EXCLUDED.github_repository,
         status = EXCLUDED.status`,
      [
        input.allow.allowId,
        input.allow.tenantId,
        input.allow.spaceKey,
        input.allow.projectKey,
        JSON.stringify(input.allow.productIds),
        input.allow.githubRepository ?? null,
        input.allow.status,
      ],
    );
    await this.pool.query(`UPDATE catalog_meta SET catalog_id = $1`, [
      `catalog-${input.now}`,
    ]);
    const snapshot = await this.#loadSnapshot();
    if (!snapshot) {
      throw new Error("catalog does not exist");
    }
    return snapshot;
  }

  async upsertConnectorCredentialRef(input: {
    credentialRef: ConnectorCredentialRefRecord;
    now: string;
  }): Promise<TenantProductCatalogSnapshot> {
    await this.pool.query(
      `INSERT INTO catalog_connector_credential_refs (
         credential_ref_id, tenant_id, kind, kv_secret_name, status
       ) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (credential_ref_id) DO UPDATE SET
         tenant_id = EXCLUDED.tenant_id,
         kind = EXCLUDED.kind,
         kv_secret_name = EXCLUDED.kv_secret_name,
         status = EXCLUDED.status`,
      [
        input.credentialRef.credentialRefId,
        input.credentialRef.tenantId,
        input.credentialRef.kind,
        input.credentialRef.kvSecretName,
        input.credentialRef.status,
      ],
    );
    await this.pool.query(`UPDATE catalog_meta SET catalog_id = $1`, [
      `catalog-${input.now}`,
    ]);
    const snapshot = await this.#loadSnapshot();
    if (!snapshot) {
      throw new Error("catalog does not exist");
    }
    return snapshot;
  }

  async #insertAllow(
    client: Queryable,
    allow: BacklogProjectAllowRecord,
  ): Promise<void> {
    await client.query(
      `INSERT INTO catalog_backlog_project_allows (
         allow_id, tenant_id, space_key, project_key,
         product_ids, github_repository, status
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
      [
        allow.allowId,
        allow.tenantId,
        allow.spaceKey,
        allow.projectKey,
        JSON.stringify(allow.productIds),
        allow.githubRepository ?? null,
        allow.status,
      ],
    );
  }

  async #insertCredentialRef(
    client: Queryable,
    ref: ConnectorCredentialRefRecord,
  ): Promise<void> {
    await client.query(
      `INSERT INTO catalog_connector_credential_refs (
         credential_ref_id, tenant_id, kind, kv_secret_name, status
       ) VALUES ($1, $2, $3, $4, $5)`,
      [
        ref.credentialRefId,
        ref.tenantId,
        ref.kind,
        ref.kvSecretName,
        ref.status,
      ],
    );
  }

  async #loadSnapshot(): Promise<TenantProductCatalogSnapshot | null> {
    // Sent together: the database can be far away, so waiting for each in turn is slow.
    const [meta, tenants, products, allows, credentials] = await Promise.all([
      this.pool.query<MetaRow>(
        `SELECT catalog_id, created_at FROM catalog_meta LIMIT 1`,
      ),
      this.pool.query<TenantRow>(
        `SELECT tenant_id, display_name, kind, status FROM catalog_tenants ORDER BY tenant_id`,
      ),
      this.pool.query<ProductRow>(
        `SELECT product_id, tenant_id, display_name, status, github_repository, source_access
         FROM catalog_products ORDER BY product_id`,
      ),
      this.pool.query<AllowRow>(
        `SELECT allow_id, tenant_id, space_key, project_key, product_ids,
                github_repository, status
         FROM catalog_backlog_project_allows ORDER BY allow_id`,
      ),
      this.pool.query<CredentialRow>(
        `SELECT credential_ref_id, tenant_id, kind, kv_secret_name, status
         FROM catalog_connector_credential_refs ORDER BY credential_ref_id`,
      ),
    ]);
    const metaRow = meta.rows[0];
    if (!metaRow) {
      return null;
    }

    return {
      catalogId: metaRow.catalog_id,
      createdAt: toIso(metaRow.created_at),
      tenants: tenants.rows.map((row) => ({
        tenantId: row.tenant_id,
        displayName: row.display_name,
        kind: row.kind,
        status: row.status,
      })),
      products: products.rows.map((row) => ({
        productId: row.product_id,
        tenantId: row.tenant_id,
        displayName: row.display_name,
        status: row.status,
        ...(row.github_repository
          ? { githubRepository: row.github_repository }
          : {}),
        ...(row.source_access
          ? {
              sourceAccess: (typeof row.source_access === "string"
                ? JSON.parse(row.source_access)
                : row.source_access) as ProductSourceAccess,
            }
          : {}),
      })),
      backlogProjectAllows: allows.rows.map((row) => ({
        allowId: row.allow_id,
        tenantId: row.tenant_id,
        spaceKey: row.space_key,
        projectKey: row.project_key,
        productIds: parseStringArray(row.product_ids),
        status: row.status,
        ...(row.github_repository
          ? { githubRepository: row.github_repository }
          : {}),
      })),
      connectorCredentialRefs: credentials.rows.map((row) => ({
        credentialRefId: row.credential_ref_id,
        tenantId: row.tenant_id,
        kind: row.kind,
        kvSecretName: row.kv_secret_name,
        status: row.status,
      })),
    };
  }
}
