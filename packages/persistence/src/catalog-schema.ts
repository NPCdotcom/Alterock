export const CATALOG_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS catalog_meta (
  catalog_id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog_tenants (
  tenant_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog_products (
  product_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES catalog_tenants(tenant_id),
  display_name TEXT NOT NULL,
  status TEXT NOT NULL,
  github_repository TEXT
);

CREATE TABLE IF NOT EXISTS catalog_backlog_project_allows (
  allow_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES catalog_tenants(tenant_id),
  space_key TEXT NOT NULL,
  project_key TEXT NOT NULL,
  product_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  github_repository TEXT,
  status TEXT NOT NULL,
  UNIQUE (tenant_id, space_key, project_key)
);

CREATE TABLE IF NOT EXISTS catalog_connector_credential_refs (
  credential_ref_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES catalog_tenants(tenant_id),
  kind TEXT NOT NULL,
  kv_secret_name TEXT NOT NULL,
  status TEXT NOT NULL,
  UNIQUE (tenant_id, kind)
);

CREATE INDEX IF NOT EXISTS catalog_products_tenant_idx
  ON catalog_products (tenant_id);

CREATE INDEX IF NOT EXISTS catalog_allows_tenant_idx
  ON catalog_backlog_project_allows (tenant_id);
`;
