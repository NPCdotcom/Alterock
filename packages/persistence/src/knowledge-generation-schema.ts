export const KNOWLEDGE_GENERATION_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS knowledge_generations (
  generation_id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  home_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  version INTEGER NOT NULL,
  state TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  activated_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS knowledge_generations_home_kind_version_uidx
  ON knowledge_generations (tenant_id, home_id, kind, version);

CREATE INDEX IF NOT EXISTS knowledge_generations_home_kind_idx
  ON knowledge_generations (tenant_id, home_id, kind, version DESC);
`;
