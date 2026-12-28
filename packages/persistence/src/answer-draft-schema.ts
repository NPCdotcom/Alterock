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

export const REVIEW_COMMENT_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS answer_review_comments (
  comment_id UUID PRIMARY KEY,
  inquiry_id UUID NOT NULL,
  draft_id UUID NOT NULL,
  tenant_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  verdict TEXT,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS answer_review_comments_inquiry_idx
  ON answer_review_comments (inquiry_id, created_at);
`;

/** Rows are only added. draft holds the whole draft as it was at that moment. */
/** Only grows. seq stops two people from deciding on the same state. */
export const ANSWER_LESSON_DECISIONS_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS answer_lesson_decisions (
  decision_id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  status TEXT NOT NULL,
  actor TEXT NOT NULL,
  decided_at TIMESTAMPTZ NOT NULL,
  UNIQUE (tenant_id, lesson_id, seq)
);
`;

/** Lessons that did not come with the program. Only test is ever updated. */
export const ANSWER_LESSONS_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS answer_lessons (
  tenant_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  situation TEXT NOT NULL,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  source TEXT NOT NULL,
  test JSONB,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (tenant_id, lesson_id)
);
`;

export const ANSWER_DRAFT_HISTORY_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS answer_draft_history (
  record_id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  inquiry_id UUID NOT NULL,
  draft_id UUID NOT NULL,
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL,
  actor TEXT NOT NULL,
  draft JSONB NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS answer_draft_history_inquiry_idx
  ON answer_draft_history (inquiry_id, recorded_at, seq);
`;
