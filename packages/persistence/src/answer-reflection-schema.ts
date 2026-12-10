export const ANSWER_REFLECTION_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS answer_reflections (
  reflection_id UUID PRIMARY KEY,
  natural_key TEXT NOT NULL UNIQUE,
  draft_id UUID NOT NULL,
  inquiry_id UUID NOT NULL,
  tenant_id TEXT NOT NULL,
  target TEXT NOT NULL,
  status TEXT NOT NULL,
  body TEXT NOT NULL,
  actor TEXT NOT NULL,
  external_comment_id TEXT,
  last_error TEXT,
  attempt_count INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS answer_reflections_draft_updated_idx
  ON answer_reflections (draft_id, updated_at DESC);
`;
