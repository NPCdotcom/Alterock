/**
 * open_key is set while a draft is open and published_key while a document is
 * published, so each label has at most one of either.
 */
export const LABEL_DOCUMENT_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS label_documents (
  document_id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  home_id TEXT NOT NULL,
  label_key TEXT NOT NULL,
  open_key TEXT UNIQUE,
  published_key TEXT UNIQUE,
  state TEXT NOT NULL,
  version INTEGER NOT NULL,
  lease_until TIMESTAMPTZ,
  detail JSONB NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS label_documents_home_idx
  ON label_documents (tenant_id, home_id, created_at);

CREATE TABLE IF NOT EXISTS reference_answers (
  inquiry_id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  home_id TEXT NOT NULL,
  answer TEXT NOT NULL,
  saved_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS reference_answers_home_idx
  ON reference_answers (tenant_id, home_id);

CREATE TABLE IF NOT EXISTS received_materials (
  material_id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  home_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  given_by TEXT NOT NULL,
  given_on TEXT NOT NULL,
  saved_by TEXT NOT NULL,
  saved_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS received_materials_home_idx
  ON received_materials (tenant_id, home_id, saved_at);
`;
