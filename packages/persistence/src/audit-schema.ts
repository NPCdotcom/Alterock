export const AUDIT_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS audit_records (
  audit_id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  inquiry_id UUID NOT NULL,
  correlation_id TEXT NOT NULL,
  category TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  object_type TEXT NOT NULL,
  object_id TEXT NOT NULL,
  product_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  from_state TEXT,
  to_state TEXT,
  detail JSONB,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS audit_records_inquiry_created_idx
  ON audit_records (inquiry_id, created_at);
`;
