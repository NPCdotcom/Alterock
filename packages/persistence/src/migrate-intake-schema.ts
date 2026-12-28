import type { Pool, PoolClient } from "pg";
import { INTAKE_SCHEMA_SQL } from "./intake-schema.js";
import { retryMigration } from "./retry-migration.js";

export type IntakeMigrationId =
  | "2026-12-09-ensure-intake-jobs-backoff-transport-columns"
  | "2026-12-09-ensure-intake-jobs-transport-lease-columns"
  | "2026-12-09-ensure-outbox-events-lease-columns"
  | "2026-12-09-ensure-inquiries-labels-column"
  | "2026-12-10-ensure-inquiries-label-confirmation-status";

export type IntakeMigration = {
  id: IntakeMigrationId;
  up: (client: Pool | PoolClient) => Promise<void>;
};

export type ApplyIntakeMigrationsResult = {
  applied: IntakeMigrationId[];
  skipped: IntakeMigrationId[];
};

const SCHEMA_MIGRATIONS_SQL = `
CREATE TABLE schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL
);
`;

async function tableExists(
  client: Pool | PoolClient,
  tableName: string,
): Promise<boolean> {
  const result = await client.query(
    `SELECT 1
     FROM information_schema.tables
     WHERE table_name = $1`,
    [tableName],
  );
  return (result.rowCount ?? 0) > 0;
}

async function ensureTable(
  client: Pool | PoolClient,
  tableName: string,
  createSql: string,
): Promise<void> {
  if (await tableExists(client, tableName)) {
    return;
  }
  try {
    await client.query(createSql);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/already exists/i.test(message) || (await tableExists(client, tableName))) {
      return;
    }
    throw error;
  }
}

async function listColumns(
  client: Pool | PoolClient,
  tableName: string,
): Promise<Set<string>> {
  const result = await client.query<{ column_name: string }>(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_name = $1`,
    [tableName],
  );
  return new Set(result.rows.map((row) => row.column_name));
}

async function ensureIntakeJobsBackoffTransportColumns(
  client: Pool | PoolClient,
): Promise<void> {
  const columns = await listColumns(client, "intake_jobs");

  if (!columns.has("next_attempt_at")) {
    await client.query(
      `ALTER TABLE intake_jobs ADD COLUMN next_attempt_at TIMESTAMPTZ`,
    );
  }

  if (!columns.has("transport_state")) {
    // Add nullable first so existing rows are backfilled explicitly (pg-mem
    // does not always apply DEFAULT to pre-existing rows on ADD COLUMN).
    await client.query(`ALTER TABLE intake_jobs ADD COLUMN transport_state TEXT`);
  }

  await client.query(
    `UPDATE intake_jobs
     SET transport_state = 'pending'
     WHERE transport_state IS NULL`,
  );
}

async function ensureIntakeJobsTransportLeaseColumns(
  client: Pool | PoolClient,
): Promise<void> {
  const columns = await listColumns(client, "intake_jobs");
  if (!columns.has("transport_lease_owner")) {
    await client.query(
      `ALTER TABLE intake_jobs ADD COLUMN transport_lease_owner TEXT`,
    );
  }
  if (!columns.has("transport_lease_until")) {
    await client.query(
      `ALTER TABLE intake_jobs ADD COLUMN transport_lease_until TIMESTAMPTZ`,
    );
  }
}

async function ensureOutboxEventsLeaseColumns(
  client: Pool | PoolClient,
): Promise<void> {
  if (!(await tableExists(client, "outbox_events"))) {
    await client.query(`
CREATE TABLE outbox_events (
  outbox_id UUID PRIMARY KEY,
  event_type TEXT NOT NULL,
  aggregate_id UUID NOT NULL,
  payload JSONB NOT NULL,
  state TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  lease_owner TEXT,
  lease_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL
)`);
    return;
  }

  const columns = await listColumns(client, "outbox_events");
  if (!columns.has("version")) {
    await client.query(
      `ALTER TABLE outbox_events ADD COLUMN version INTEGER`,
    );
    await client.query(
      `UPDATE outbox_events SET version = 1 WHERE version IS NULL`,
    );
  }
  if (!columns.has("lease_owner")) {
    await client.query(`ALTER TABLE outbox_events ADD COLUMN lease_owner TEXT`);
  }
  if (!columns.has("lease_until")) {
    await client.query(
      `ALTER TABLE outbox_events ADD COLUMN lease_until TIMESTAMPTZ`,
    );
  }
}

async function ensureInquiriesLabelsColumn(
  client: Pool | PoolClient,
): Promise<void> {
  if (!(await tableExists(client, "inquiries"))) {
    return;
  }
  const columns = await listColumns(client, "inquiries");
  if (!columns.has("labels")) {
    await client.query(`ALTER TABLE inquiries ADD COLUMN labels JSONB`);
  }
  await client.query(
    `UPDATE inquiries
     SET labels = '[]'::jsonb
     WHERE labels IS NULL`,
  );
  if (!columns.has("updated_at")) {
    await client.query(`ALTER TABLE inquiries ADD COLUMN updated_at TIMESTAMPTZ`);
  }
}

export const INTAKE_MIGRATIONS: IntakeMigration[] = [
  {
    id: "2026-12-09-ensure-intake-jobs-backoff-transport-columns",
    up: ensureIntakeJobsBackoffTransportColumns,
  },
  {
    id: "2026-12-09-ensure-intake-jobs-transport-lease-columns",
    up: ensureIntakeJobsTransportLeaseColumns,
  },
  {
    id: "2026-12-09-ensure-outbox-events-lease-columns",
    up: ensureOutboxEventsLeaseColumns,
  },
  {
    id: "2026-12-09-ensure-inquiries-labels-column",
    up: ensureInquiriesLabelsColumn,
  },
  {
    id: "2026-12-10-ensure-inquiries-label-confirmation-status",
    up: ensureInquiriesLabelConfirmationStatus,
  },
];

async function ensureInquiriesLabelConfirmationStatus(
  client: Pool | PoolClient,
): Promise<void> {
  if (!(await tableExists(client, "inquiries"))) {
    return;
  }
  const columns = await listColumns(client, "inquiries");
  if (!columns.has("label_confirmation_status")) {
    await client.query(
      `ALTER TABLE inquiries ADD COLUMN label_confirmation_status TEXT`,
    );
  }
  await client.query(
    `UPDATE inquiries
     SET label_confirmation_status = 'none'
     WHERE label_confirmation_status IS NULL
       AND classification_status = 'pending'`,
  );
  await client.query(
    `UPDATE inquiries
     SET label_confirmation_status = 'proposed'
     WHERE label_confirmation_status IS NULL
       AND classification_status = 'classified'
       AND state = 'classified'`,
  );
  await client.query(
    `UPDATE inquiries
     SET label_confirmation_status = 'confirmed'
     WHERE label_confirmation_status IS NULL
       AND state = 'labels_confirmed'`,
  );
  await client.query(
    `UPDATE inquiries
     SET label_confirmation_status = 'none'
     WHERE label_confirmation_status IS NULL`,
  );
}

export async function applyIntakeMigrations(
  client: Pool | PoolClient,
  now: string = new Date().toISOString(),
): Promise<ApplyIntakeMigrationsResult> {
  return retryMigration(() => applyOnce(client, now));
}

async function applyOnce(
  client: Pool | PoolClient,
  now: string,
): Promise<ApplyIntakeMigrationsResult> {
  // Avoid re-CREATE on existing tables (pg-mem cannot no-op IF NOT EXISTS).
  await ensureTable(client, "schema_migrations", SCHEMA_MIGRATIONS_SQL);

  // Greenfield only; brownfield relies on versioned ALTERs below.
  if (!(await tableExists(client, "intake_jobs"))) {
    await client.query(INTAKE_SCHEMA_SQL);
  }

  const applied: IntakeMigrationId[] = [];
  const skipped: IntakeMigrationId[] = [];

  for (const migration of INTAKE_MIGRATIONS) {
    const existing = await client.query(
      `SELECT 1 FROM schema_migrations WHERE id = $1`,
      [migration.id],
    );
    if ((existing.rowCount ?? 0) > 0) {
      skipped.push(migration.id);
      continue;
    }

    await migration.up(client);
    await client.query(
      `INSERT INTO schema_migrations (id, applied_at) VALUES ($1, $2::timestamptz)
       ON CONFLICT (id) DO NOTHING`,
      [migration.id, now],
    );
    applied.push(migration.id);
  }

  return { applied, skipped };
}
