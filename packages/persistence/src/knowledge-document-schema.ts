export const KNOWLEDGE_DOCUMENT_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS knowledge_documents (
  document_id UUID PRIMARY KEY,
  natural_key TEXT NOT NULL UNIQUE,
  tenant_id TEXT NOT NULL,
  home_id TEXT NOT NULL,
  generation_id UUID NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  label_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
  share_scope TEXT NOT NULL,
  sensitivity TEXT NOT NULL,
  source JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS knowledge_documents_tenant_home_gen_idx
  ON knowledge_documents (tenant_id, home_id, generation_id);
`;
