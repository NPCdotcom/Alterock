export const INTAKE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS intake_events (
  source_event_key TEXT PRIMARY KEY,
  receipt_id UUID NOT NULL,
  correlation_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  space_key TEXT NOT NULL,
  project_key TEXT NOT NULL,
  issue_key TEXT NOT NULL,
  event_type TEXT NOT NULL,
  product_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  share_scope TEXT NOT NULL DEFAULT 'company',
  github_provider TEXT NOT NULL,
  github_repository TEXT NOT NULL,
  state TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS intake_jobs (
  job_id UUID PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  job_type TEXT NOT NULL,
  source_event_key TEXT NOT NULL REFERENCES intake_events(source_event_key),
  inquiry_id UUID,
  state TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  lease_owner TEXT,
  lease_until TIMESTAMPTZ,
  next_attempt_at TIMESTAMPTZ,
  transport_state TEXT NOT NULL DEFAULT 'pending',
  transport_lease_owner TEXT,
  transport_lease_until TIMESTAMPTZ,
  last_error_category TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS inquiries (
  inquiry_id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  space_key TEXT NOT NULL,
  project_key TEXT NOT NULL,
  issue_key TEXT NOT NULL,
  natural_key TEXT NOT NULL UNIQUE,
  product_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  share_scope TEXT NOT NULL DEFAULT 'company',
  github_provider TEXT NOT NULL,
  github_repository TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  source_url TEXT NOT NULL,
  created_by TEXT,
  source_created_at TIMESTAMPTZ,
  classification_status TEXT NOT NULL,
  label_confirmation_status TEXT NOT NULL DEFAULT 'none',
  state TEXT NOT NULL,
  labels JSONB NOT NULL DEFAULT '[]'::jsonb,
  schema_version TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS outbox_events (
  outbox_id UUID PRIMARY KEY,
  event_type TEXT NOT NULL,
  aggregate_id UUID NOT NULL,
  payload JSONB NOT NULL,
  state TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  lease_owner TEXT,
  lease_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS external_links (
  link_id UUID PRIMARY KEY,
  natural_key TEXT NOT NULL UNIQUE,
  inquiry_id UUID NOT NULL UNIQUE,
  provider TEXT NOT NULL,
  repository TEXT NOT NULL,
  state TEXT NOT NULL,
  marker TEXT NOT NULL,
  external_number INTEGER,
  external_url TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS transition_records (
  transition_id UUID PRIMARY KEY,
  object_type TEXT NOT NULL,
  object_id TEXT NOT NULL,
  from_state TEXT NOT NULL,
  to_state TEXT NOT NULL,
  actor TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS intake_jobs_source_event_key_idx
  ON intake_jobs (source_event_key);

CREATE INDEX IF NOT EXISTS outbox_events_aggregate_id_idx
  ON outbox_events (aggregate_id);
`;
