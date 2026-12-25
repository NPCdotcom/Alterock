export const TAXONOMY_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS taxonomy_versions (
  taxonomy_version_id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  home_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  state TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  UNIQUE (tenant_id, home_id, version)
);

CREATE TABLE IF NOT EXISTS taxonomy_labels (
  label_id TEXT PRIMARY KEY,
  taxonomy_version_id UUID NOT NULL REFERENCES taxonomy_versions(taxonomy_version_id),
  label_key TEXT NOT NULL,
  display_name TEXT NOT NULL,
  aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
  match_hints JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL,
  merged_into_key TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  UNIQUE (taxonomy_version_id, label_key)
);

CREATE INDEX IF NOT EXISTS taxonomy_versions_home_idx
  ON taxonomy_versions (tenant_id, home_id, state);
`;

/** open_key is set while a proposal is open, so each home has at most one. */
export const TAXONOMY_PROPOSAL_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS taxonomy_proposals (
  proposal_id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  home_id TEXT NOT NULL,
  open_key TEXT UNIQUE,
  state TEXT NOT NULL,
  version INTEGER NOT NULL,
  lease_until TIMESTAMPTZ,
  detail JSONB NOT NULL,
  created_by TEXT NOT NULL,
  decided_by TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS taxonomy_proposals_home_idx
  ON taxonomy_proposals (tenant_id, home_id, created_at);
`;
