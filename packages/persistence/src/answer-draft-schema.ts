export const ANSWER_DRAFT_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS answer_drafts (
  draft_id UUID PRIMARY KEY,
  inquiry_id UUID NOT NULL,
  tenant_id TEXT NOT NULL,
  status TEXT NOT NULL,
  title TEXT NOT NULL,
  segments JSONB NOT NULL,
  search_criteria_label_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  decided_by TEXT,
  decision_note TEXT,
  composer_mode TEXT,
  prompt_version TEXT,
  model_deployment TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS answer_drafts_inquiry_updated_idx
  ON answer_drafts (inquiry_id, updated_at DESC);
`;
