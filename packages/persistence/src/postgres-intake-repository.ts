import { randomUUID } from "node:crypto";
import type {
  CanonicalIssue,
  ExternalLinkRecord,
  ExternalLinkState,
  InquiryAcceptedV1,
  InquiryLabelAssignment,
  InquiryRecord,
  IntakeJobRecord,
  IntakeJobState,
  IntakeJobType,
  JobTransportState,
  IntakeRepository,
  IntakeWorkerRepository,
  OutboxEventRecord,
  SourceEventRecord,
  TransitionRecord,
  WorkerFailureCategory,
} from "@alterock/domain";
import type { Pool, PoolClient } from "pg";

type Queryable = Pick<Pool, "query"> | Pick<PoolClient, "query">;

type EventRow = {
  source_event_key: string;
  receipt_id: string;
  correlation_id: string;
  tenant_id: string;
  space_key: string;
  project_key: string;
  issue_key: string;
  event_type: string;
  product_ids: unknown;
  share_scope: "company";
  github_provider: "github";
  github_repository: string;
  state: "accepted" | "processed";
  created_at: Date | string;
};

type JobRow = {
  job_id: string;
  idempotency_key: string;
  job_type: IntakeJobType;
  source_event_key: string;
  inquiry_id: string | null;
  state: IntakeJobState;
  attempts: number;
  version: number;
  lease_owner: string | null;
  lease_until: Date | string | null;
  next_attempt_at: Date | string | null;
  transport_state: JobTransportState | null;
  transport_lease_owner: string | null;
  transport_lease_until: Date | string | null;
  last_error_category: string | null;
  created_at: Date | string;
  updated_at: Date | string;
};

type LinkRow = {
  link_id: string;
  natural_key: string;
  inquiry_id: string;
  provider: "github";
  repository: string;
  state: ExternalLinkState;
  marker: string;
  external_number: number | null;
  external_url: string | null;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
};

type InquiryRow = {
  inquiry_id: string;
  tenant_id: string;
  space_key: string;
  project_key: string;
  issue_key: string;
  natural_key: string;
  product_ids: unknown;
  share_scope: "company";
  github_provider: "github";
  github_repository: string;
  title: string;
  body: string;
  source_url: string;
  created_by: string | null;
  source_created_at: Date | string | null;
  classification_status: InquiryRecord["classificationStatus"];
  label_confirmation_status: InquiryRecord["labelConfirmationStatus"] | null;
  state: InquiryRecord["state"];
  labels: unknown;
  schema_version: "InquiryAccepted.v1";
  created_at: Date | string;
  updated_at: Date | string | null;
};

type OutboxRow = {
  outbox_id: string;
  event_type: "InquiryAccepted.v1";
  aggregate_id: string;
  payload: unknown;
  state: "pending" | "delivered";
  version: number | null;
  lease_owner: string | null;
  lease_until: Date | string | null;
  created_at: Date | string;
};

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return toIso(value);
}

function parseProductIds(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map(String);
  }
  if (typeof value === "string") {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  }
  return [];
}

function parseLabels(value: unknown): InquiryLabelAssignment[] {
  const raw =
    typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((item) => ({
      labelId: String(item.labelId ?? ""),
      labelKey: String(item.labelKey ?? ""),
      confidence: Number(item.confidence ?? 0),
    }))
    .filter((item) => item.labelId && item.labelKey);
}

function mapEvent(row: EventRow): SourceEventRecord {
  return {
    sourceEventKey: row.source_event_key,
    receiptId: row.receipt_id,
    correlationId: row.correlation_id,
    tenantId: row.tenant_id,
    spaceKey: row.space_key,
    projectKey: row.project_key,
    issueKey: row.issue_key,
    eventType: row.event_type,
    productIds: parseProductIds(row.product_ids),
    shareScope: row.share_scope,
    githubTarget: {
      provider: row.github_provider,
      repository: row.github_repository,
    },
    state: row.state,
    createdAt: toIso(row.created_at),
  };
}

function mapJob(row: JobRow): IntakeJobRecord {
  return {
    jobId: row.job_id,
    idempotencyKey: row.idempotency_key,
    type: row.job_type,
    sourceEventKey: row.source_event_key,
    inquiryId: row.inquiry_id ?? undefined,
    state: row.state,
    attempts: Number(row.attempts),
    version: Number(row.version),
    leaseOwner: row.lease_owner ?? undefined,
    leaseUntil: toIsoOrNull(row.lease_until) ?? undefined,
    nextAttemptAt: toIsoOrNull(row.next_attempt_at) ?? undefined,
    transportState: row.transport_state ?? "pending",
    transportLeaseOwner: row.transport_lease_owner ?? undefined,
    transportLeaseUntil: toIsoOrNull(row.transport_lease_until) ?? undefined,
    lastErrorCategory: row.last_error_category ?? undefined,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapLink(row: LinkRow): ExternalLinkRecord {
  return {
    linkId: row.link_id,
    naturalKey: row.natural_key,
    inquiryId: row.inquiry_id,
    provider: row.provider,
    repository: row.repository,
    state: row.state,
    marker: row.marker,
    externalNumber: row.external_number,
    externalUrl: row.external_url,
    version: Number(row.version),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapInquiry(row: InquiryRow): InquiryRecord {
  return {
    inquiryId: row.inquiry_id,
    tenantId: row.tenant_id,
    spaceKey: row.space_key,
    projectKey: row.project_key,
    issueKey: row.issue_key,
    naturalKey: row.natural_key,
    productIds: parseProductIds(row.product_ids),
    shareScope: row.share_scope,
    githubTarget: {
      provider: row.github_provider,
      repository: row.github_repository,
    },
    title: row.title,
    body: row.body,
    sourceUrl: row.source_url,
    createdBy: row.created_by,
    sourceCreatedAt: toIsoOrNull(row.source_created_at),
    classificationStatus: row.classification_status,
    labelConfirmationStatus: row.label_confirmation_status ?? "none",
    state: row.state,
    labels: parseLabels(row.labels),
    schemaVersion: row.schema_version,
    createdAt: toIso(row.created_at),
    updatedAt: toIsoOrNull(row.updated_at) ?? undefined,
  };
}

function mapOutbox(row: OutboxRow): OutboxEventRecord {
  const payload =
    typeof row.payload === "string"
      ? (JSON.parse(row.payload) as InquiryAcceptedV1)
      : (row.payload as InquiryAcceptedV1);
  return {
    outboxId: row.outbox_id,
    eventType: row.event_type,
    aggregateId: row.aggregate_id,
    payload,
    state: row.state,
    version: Number(row.version ?? 1),
    leaseOwner: row.lease_owner ?? undefined,
    leaseUntil: toIsoOrNull(row.lease_until) ?? undefined,
    createdAt: toIso(row.created_at),
  };
}

function buildInquiryAcceptedPayload(input: {
  inquiry: InquiryRecord;
  correlationId: string;
  now: string;
}): InquiryAcceptedV1 {
  return {
    schemaVersion: "InquiryAccepted.v1",
    eventId: randomUUID(),
    occurredAt: input.now,
    correlationId: input.correlationId,
    inquiryId: input.inquiry.inquiryId,
    tenantId: input.inquiry.tenantId,
    productIds: [...input.inquiry.productIds],
    shareScope: input.inquiry.shareScope,
    source: {
      type: "backlog",
      spaceKey: input.inquiry.spaceKey,
      projectKey: input.inquiry.projectKey,
      issueKey: input.inquiry.issueKey,
      sourceUrl: input.inquiry.sourceUrl,
    },
    github: {
      target: { ...input.inquiry.githubTarget },
    },
    title: input.inquiry.title,
    body: input.inquiry.body,
    createdAt: input.inquiry.sourceCreatedAt,
    createdBy: input.inquiry.createdBy,
    classificationStatus: "pending",
  };
}

async function getEvent(
  client: Queryable,
  sourceEventKey: string,
): Promise<SourceEventRecord | null> {
  const result = await client.query<EventRow>(
    `SELECT *
     FROM intake_events
     WHERE source_event_key = $1`,
    [sourceEventKey],
  );
  const row = result.rows[0];
  return row ? mapEvent(row) : null;
}

async function getJobRow(
  client: Queryable,
  jobId: string,
): Promise<IntakeJobRecord | null> {
  const result = await client.query<JobRow>(
    `SELECT *
     FROM intake_jobs
     WHERE job_id = $1`,
    [jobId],
  );
  const row = result.rows[0];
  return row ? mapJob(row) : null;
}

async function getInquiryByNaturalKey(
  client: Queryable,
  naturalKey: string,
): Promise<InquiryRecord | null> {
  const result = await client.query<InquiryRow>(
    `SELECT *
     FROM inquiries
     WHERE natural_key = $1`,
    [naturalKey],
  );
  const row = result.rows[0];
  return row ? mapInquiry(row) : null;
}

async function getInquiryById(
  client: Queryable,
  inquiryId: string,
): Promise<InquiryRecord | null> {
  const result = await client.query<InquiryRow>(
    `SELECT *
     FROM inquiries
     WHERE inquiry_id = $1`,
    [inquiryId],
  );
  const row = result.rows[0];
  return row ? mapInquiry(row) : null;
}

async function getLinkByInquiry(
  client: Queryable,
  inquiryId: string,
): Promise<ExternalLinkRecord | null> {
  const result = await client.query<LinkRow>(
    `SELECT *
     FROM external_links
     WHERE inquiry_id = $1`,
    [inquiryId],
  );
  const row = result.rows[0];
  return row ? mapLink(row) : null;
}

async function getOutboxForInquiry(
  client: Queryable,
  inquiryId: string,
): Promise<OutboxEventRecord | null> {
  const result = await client.query<OutboxRow>(
    `SELECT *
     FROM outbox_events
     WHERE aggregate_id = $1
     ORDER BY created_at ASC
     LIMIT 1`,
    [inquiryId],
  );
  const row = result.rows[0];
  return row ? mapOutbox(row) : null;
}

async function getOutboxById(
  client: Queryable,
  outboxId: string,
): Promise<OutboxEventRecord | null> {
  const result = await client.query<OutboxRow>(
    `SELECT *
     FROM outbox_events
     WHERE outbox_id = $1`,
    [outboxId],
  );
  const row = result.rows[0];
  return row ? mapOutbox(row) : null;
}

async function insertTransition(
  client: Queryable,
  transition: TransitionRecord,
): Promise<void> {
  await client.query(
    `INSERT INTO transition_records (
       transition_id, object_type, object_id, from_state, to_state,
       actor, correlation_id, created_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz)`,
    [
      transition.transitionId,
      transition.objectType,
      transition.objectId,
      transition.from,
      transition.to,
      transition.actor,
      transition.correlationId,
      transition.createdAt,
    ],
  );
}

export class PostgresIntakeRepository implements IntakeRepository, IntakeWorkerRepository {
  constructor(private readonly pool: Pool) {}

  async acceptAtomic(input: {
    event: {
      tenantId: string;
      spaceKey: string;
      projectKey: string;
      issueKey: string;
      eventType: string;
    };
    routing: {
      productIds: string[];
      githubTarget: SourceEventRecord["githubTarget"];
    };
    sourceEventKey: string;
    correlationId: string;
    now: string;
  }): Promise<
    | { outcome: "created"; record: SourceEventRecord; job: IntakeJobRecord }
    | { outcome: "duplicate"; record: SourceEventRecord }
  > {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");

      const existing = await getEvent(client, input.sourceEventKey);
      if (existing) {
        await client.query("COMMIT");
        return { outcome: "duplicate", record: existing };
      }

      const record: SourceEventRecord = {
        sourceEventKey: input.sourceEventKey,
        receiptId: randomUUID(),
        correlationId: input.correlationId,
        tenantId: input.event.tenantId,
        spaceKey: input.event.spaceKey,
        projectKey: input.event.projectKey,
        issueKey: input.event.issueKey,
        eventType: input.event.eventType,
        productIds: [...input.routing.productIds],
        shareScope: "company",
        githubTarget: { ...input.routing.githubTarget },
        state: "accepted",
        createdAt: input.now,
      };

      const job: IntakeJobRecord = {
        jobId: randomUUID(),
        idempotencyKey: `fetch-canonical-issue:${input.sourceEventKey}:1`,
        type: "fetch-canonical-issue",
        sourceEventKey: input.sourceEventKey,
        state: "queued",
        attempts: 0,
        version: 1,
        transportState: "pending",
        createdAt: input.now,
        updatedAt: input.now,
      };

      const transition: TransitionRecord = {
        transitionId: randomUUID(),
        objectType: "SourceEvent",
        objectId: record.receiptId,
        from: "received",
        to: "accepted",
        actor: "system:intake-api",
        correlationId: input.correlationId,
        createdAt: input.now,
      };

      try {
        await client.query(
          `INSERT INTO intake_events (
             source_event_key, receipt_id, correlation_id, tenant_id,
             space_key, project_key, issue_key, event_type, product_ids,
             share_scope, github_provider, github_repository, state, created_at
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14::timestamptz
           )`,
          [
            record.sourceEventKey,
            record.receiptId,
            record.correlationId,
            record.tenantId,
            record.spaceKey,
            record.projectKey,
            record.issueKey,
            record.eventType,
            JSON.stringify(record.productIds),
            record.shareScope,
            record.githubTarget.provider,
            record.githubTarget.repository,
            record.state,
            record.createdAt,
          ],
        );
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === "23505") {
          await client.query("ROLLBACK");
          const raced = await getEvent(client, input.sourceEventKey);
          if (!raced) {
            throw error;
          }
          return { outcome: "duplicate", record: raced };
        }
        throw error;
      }

      await client.query(
        `INSERT INTO intake_jobs (
           job_id, idempotency_key, job_type, source_event_key, state,
           attempts, version, transport_state, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::timestamptz,$10::timestamptz)`,
        [
          job.jobId,
          job.idempotencyKey,
          job.type,
          job.sourceEventKey,
          job.state,
          job.attempts,
          job.version,
          job.transportState,
          job.createdAt,
          job.updatedAt,
        ],
      );

      await insertTransition(client, transition);

      await client.query("COMMIT");
      return { outcome: "created", record, job };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // ignore rollback failures after aborted transaction
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async getJob(jobId: string): Promise<IntakeJobRecord | null> {
    return getJobRow(this.pool, jobId);
  }

  async getSourceEvent(sourceEventKey: string): Promise<SourceEventRecord | null> {
    return getEvent(this.pool, sourceEventKey);
  }

  async getInquiry(inquiryId: string): Promise<InquiryRecord | null> {
    return getInquiryById(this.pool, inquiryId);
  }

  async listInquiries(input: {
    tenantId: string;
    productId?: string;
  }): Promise<InquiryRecord[]> {
    const result = await this.pool.query<InquiryRow>(
      `SELECT *
       FROM inquiries
       WHERE tenant_id = $1
       ORDER BY created_at DESC`,
      [input.tenantId],
    );
    const inquiries = result.rows.map(mapInquiry);
    if (!input.productId) {
      return inquiries;
    }
    return inquiries.filter((inquiry) =>
      inquiry.productIds.includes(input.productId!),
    );
  }

  async listJobsByInquiryIds(inquiryIds: string[]): Promise<IntakeJobRecord[]> {
    if (inquiryIds.length === 0) {
      return [];
    }
    const placeholders = inquiryIds.map((_, index) => `$${index + 1}`).join(", ");
    const result = await this.pool.query<JobRow>(
      `SELECT *
       FROM intake_jobs
       WHERE inquiry_id IN (${placeholders})`,
      inquiryIds,
    );
    return result.rows.map(mapJob);
  }

  async retryPoisonJob(input: {
    jobId: string;
    actor: string;
    correlationId: string;
    now: string;
  }): Promise<
    | { outcome: "retried"; job: IntakeJobRecord }
    | { outcome: "not_poison"; job: IntakeJobRecord }
    | { outcome: "not_found" }
  > {
    const current = await getJobRow(this.pool, input.jobId);
    if (!current) {
      return { outcome: "not_found" };
    }
    if (current.state !== "poison") {
      return { outcome: "not_poison", job: current };
    }

    const updated = await this.pool.query<JobRow>(
      `UPDATE intake_jobs
       SET state = 'queued',
           version = version + 1,
           next_attempt_at = NULL,
           transport_state = 'pending',
           transport_lease_owner = NULL,
           transport_lease_until = NULL,
           lease_owner = NULL,
           lease_until = NULL,
           updated_at = $2::timestamptz
       WHERE job_id = $1
         AND state = 'poison'
       RETURNING *`,
      [input.jobId, input.now],
    );
    if ((updated.rowCount ?? 0) === 0) {
      const raced = await getJobRow(this.pool, input.jobId);
      if (!raced) {
        return { outcome: "not_found" };
      }
      return { outcome: "not_poison", job: raced };
    }
    const job = mapJob(updated.rows[0]!);
    await insertTransition(this.pool, {
      transitionId: randomUUID(),
      objectType: "IntakeJob",
      objectId: job.jobId,
      from: "poison",
      to: "queued",
      actor: input.actor,
      correlationId: input.correlationId,
      createdAt: input.now,
    });
    return { outcome: "retried", job };
  }

  async cancelPoisonJob(input: {
    jobId: string;
    actor: string;
    correlationId: string;
    now: string;
  }): Promise<
    | { outcome: "cancelled"; job: IntakeJobRecord }
    | { outcome: "not_poison"; job: IntakeJobRecord }
    | { outcome: "not_found" }
  > {
    const current = await getJobRow(this.pool, input.jobId);
    if (!current) {
      return { outcome: "not_found" };
    }
    if (current.state !== "poison") {
      return { outcome: "not_poison", job: current };
    }

    const updated = await this.pool.query<JobRow>(
      `UPDATE intake_jobs
       SET state = 'cancelled',
           version = version + 1,
           next_attempt_at = NULL,
           lease_owner = NULL,
           lease_until = NULL,
           transport_lease_owner = NULL,
           transport_lease_until = NULL,
           updated_at = $2::timestamptz
       WHERE job_id = $1
         AND state = 'poison'
       RETURNING *`,
      [input.jobId, input.now],
    );
    if ((updated.rowCount ?? 0) === 0) {
      const raced = await getJobRow(this.pool, input.jobId);
      if (!raced) {
        return { outcome: "not_found" };
      }
      return { outcome: "not_poison", job: raced };
    }
    const job = mapJob(updated.rows[0]!);
    await insertTransition(this.pool, {
      transitionId: randomUUID(),
      objectType: "IntakeJob",
      objectId: job.jobId,
      from: "poison",
      to: "cancelled",
      actor: input.actor,
      correlationId: input.correlationId,
      createdAt: input.now,
    });
    return { outcome: "cancelled", job };
  }

  async getExternalLinkByInquiry(inquiryId: string): Promise<ExternalLinkRecord | null> {
    return getLinkByInquiry(this.pool, inquiryId);
  }

  async listExternalLinksByInquiryIds(
    inquiryIds: string[],
  ): Promise<Map<string, ExternalLinkRecord>> {
    if (inquiryIds.length === 0) {
      return new Map();
    }
    const placeholders = inquiryIds.map((_, index) => `$${index + 1}`).join(", ");
    const result = await this.pool.query<LinkRow>(
      `SELECT *
       FROM external_links
       WHERE inquiry_id IN (${placeholders})`,
      inquiryIds,
    );
    return new Map(
      result.rows.map((row) => [row.inquiry_id, mapLink(row)] as const),
    );
  }

  async claimJob(input: {
    jobId: string;
    workerId: string;
    now: string;
    leaseMs: number;
  }): Promise<
    | { outcome: "claimed"; job: IntakeJobRecord }
    | { outcome: "lost"; job: IntakeJobRecord | null }
  > {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const current = await getJobRow(client, input.jobId);
      if (!current) {
        await client.query("COMMIT");
        return { outcome: "lost", job: null };
      }

      if (
        current.state === "succeeded" ||
        current.state === "poison" ||
        current.state === "cancelled"
      ) {
        await client.query("COMMIT");
        return { outcome: "lost", job: current };
      }

      const leaseActive =
        current.state === "claimed" &&
        current.leaseUntil !== undefined &&
        Date.parse(current.leaseUntil) > Date.parse(input.now);

      if (leaseActive && current.leaseOwner !== input.workerId) {
        await client.query("COMMIT");
        return { outcome: "lost", job: current };
      }

      if (
        current.state === "retry_wait" &&
        current.nextAttemptAt !== undefined &&
        Date.parse(current.nextAttemptAt) > Date.parse(input.now)
      ) {
        await client.query("COMMIT");
        return { outcome: "lost", job: current };
      }

      const leaseUntil = new Date(Date.parse(input.now) + input.leaseMs).toISOString();
      const updated = await client.query<JobRow>(
        `UPDATE intake_jobs
         SET state = 'claimed',
             version = version + 1,
             attempts = attempts + 1,
             lease_owner = $2,
             lease_until = $3::timestamptz,
             next_attempt_at = NULL,
             updated_at = $4::timestamptz
         WHERE job_id = $1
           AND version = $5
         RETURNING *`,
        [input.jobId, input.workerId, leaseUntil, input.now, current.version],
      );

      const row = updated.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        const latest = await getJobRow(client, input.jobId);
        return { outcome: "lost", job: latest };
      }

      await insertTransition(client, {
        transitionId: randomUUID(),
        objectType: "IntakeJob",
        objectId: input.jobId,
        from: current.state,
        to: "claimed",
        actor: input.workerId,
        correlationId: current.sourceEventKey,
        createdAt: input.now,
      });

      await client.query("COMMIT");
      return { outcome: "claimed", job: mapJob(row) };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // ignore
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async resolveInquiryAtomic(input: {
    sourceEvent: SourceEventRecord;
    canonical: CanonicalIssue;
    correlationId: string;
    now: string;
  }): Promise<
    | { outcome: "created"; inquiry: InquiryRecord; outbox: OutboxEventRecord }
    | { outcome: "existing"; inquiry: InquiryRecord; outbox: OutboxEventRecord }
  > {
    const naturalKey = [
      input.canonical.tenantId,
      input.canonical.spaceKey,
      input.canonical.projectKey,
      input.canonical.issueKey,
    ].join(":");

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");

      const existing = await getInquiryByNaturalKey(client, naturalKey);
      if (existing) {
        let outbox = await getOutboxForInquiry(client, existing.inquiryId);
        if (!outbox) {
          const payload = buildInquiryAcceptedPayload({
            inquiry: existing,
            correlationId: input.correlationId,
            now: input.now,
          });
          outbox = {
            outboxId: randomUUID(),
            eventType: "InquiryAccepted.v1",
            aggregateId: existing.inquiryId,
            payload,
            state: "pending",
            version: 1,
            createdAt: input.now,
          };
          await client.query(
            `INSERT INTO outbox_events (
               outbox_id, event_type, aggregate_id, payload, state, version, created_at
             ) VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7::timestamptz)`,
            [
              outbox.outboxId,
              outbox.eventType,
              outbox.aggregateId,
              JSON.stringify(outbox.payload),
              outbox.state,
              outbox.version,
              outbox.createdAt,
            ],
          );
        }
        await client.query("COMMIT");
        return { outcome: "existing", inquiry: existing, outbox };
      }

      const inquiry: InquiryRecord = {
        inquiryId: randomUUID(),
        tenantId: input.canonical.tenantId,
        spaceKey: input.canonical.spaceKey,
        projectKey: input.canonical.projectKey,
        issueKey: input.canonical.issueKey,
        naturalKey,
        productIds: [...input.sourceEvent.productIds],
        shareScope: input.sourceEvent.shareScope,
        githubTarget: { ...input.sourceEvent.githubTarget },
        title: input.canonical.title,
        body: input.canonical.body,
        sourceUrl: input.canonical.sourceUrl,
        createdBy: input.canonical.createdBy ?? null,
        sourceCreatedAt: input.canonical.createdAt ?? null,
        classificationStatus: "pending",
        labelConfirmationStatus: "none",
        state: "classification_pending",
        labels: [],
        schemaVersion: "InquiryAccepted.v1",
        createdAt: input.now,
      };

      const payload = buildInquiryAcceptedPayload({
        inquiry,
        correlationId: input.correlationId,
        now: input.now,
      });
      const outbox: OutboxEventRecord = {
        outboxId: randomUUID(),
        eventType: "InquiryAccepted.v1",
        aggregateId: inquiry.inquiryId,
        payload,
        state: "pending",
        version: 1,
        createdAt: input.now,
      };

      try {
        await client.query(
          `INSERT INTO inquiries (
             inquiry_id, tenant_id, space_key, project_key, issue_key, natural_key,
             product_ids, share_scope, github_provider, github_repository,
             title, body, source_url, created_by, source_created_at,
             classification_status, label_confirmation_status, state, labels,
             schema_version, created_at
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,$14,$15::timestamptz,
             $16,$17,$18,$19::jsonb,$20,$21::timestamptz
           )`,
          [
            inquiry.inquiryId,
            inquiry.tenantId,
            inquiry.spaceKey,
            inquiry.projectKey,
            inquiry.issueKey,
            inquiry.naturalKey,
            JSON.stringify(inquiry.productIds),
            inquiry.shareScope,
            inquiry.githubTarget.provider,
            inquiry.githubTarget.repository,
            inquiry.title,
            inquiry.body,
            inquiry.sourceUrl,
            inquiry.createdBy,
            inquiry.sourceCreatedAt,
            inquiry.classificationStatus,
            inquiry.labelConfirmationStatus,
            inquiry.state,
            JSON.stringify(inquiry.labels),
            inquiry.schemaVersion,
            inquiry.createdAt,
          ],
        );
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === "23505") {
          await client.query("ROLLBACK");
          const raced = await getInquiryByNaturalKey(client, naturalKey);
          if (!raced) {
            throw error;
          }
          const racedOutbox =
            (await getOutboxForInquiry(client, raced.inquiryId)) ??
            ({
              outboxId: randomUUID(),
              eventType: "InquiryAccepted.v1",
              aggregateId: raced.inquiryId,
              payload: buildInquiryAcceptedPayload({
                inquiry: raced,
                correlationId: input.correlationId,
                now: input.now,
              }),
              state: "pending",
              version: 1,
              createdAt: input.now,
            } satisfies OutboxEventRecord);
          return { outcome: "existing", inquiry: raced, outbox: racedOutbox };
        }
        throw error;
      }

      await client.query(
        `INSERT INTO outbox_events (
           outbox_id, event_type, aggregate_id, payload, state, version, created_at
         ) VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7::timestamptz)`,
        [
          outbox.outboxId,
          outbox.eventType,
          outbox.aggregateId,
          JSON.stringify(outbox.payload),
          outbox.state,
          outbox.version,
          outbox.createdAt,
        ],
      );

      await insertTransition(client, {
        transitionId: randomUUID(),
        objectType: "Inquiry",
        objectId: inquiry.inquiryId,
        from: "intake_pending",
        to: "classification_pending",
        actor: "system:worker",
        correlationId: input.correlationId,
        createdAt: input.now,
      });

      await client.query(
        `UPDATE intake_events
         SET state = 'processed'
         WHERE source_event_key = $1`,
        [input.sourceEvent.sourceEventKey],
      );

      const linkJobId = randomUUID();
      const linkIdempotencyKey = `ensure-github-link:${inquiry.inquiryId}:1`;
      try {
        await client.query(
          `INSERT INTO intake_jobs (
             job_id, idempotency_key, job_type, source_event_key, inquiry_id, state,
             attempts, version, transport_state, created_at, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::timestamptz,$11::timestamptz)`,
          [
            linkJobId,
            linkIdempotencyKey,
            "ensure-github-link",
            input.sourceEvent.sourceEventKey,
            inquiry.inquiryId,
            "queued",
            0,
            1,
            "pending",
            input.now,
            input.now,
          ],
        );
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code !== "23505") {
          throw error;
        }
      }

      await client.query("COMMIT");
      return { outcome: "created", inquiry, outbox };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // ignore
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async importInquiries(
    input: Parameters<IntakeWorkerRepository["importInquiries"]>[0],
  ): Promise<number> {
    if (input.inquiries.length === 0) return 0;
    // One statement for all rows: a round trip per row makes large files time out.
    const params: unknown[] = [input.actor, input.now];
    const p = (value: unknown) => `$${params.push(value)}`;
    const rows = input.inquiries.map((inquiry) => {
      const { tenantId, spaceKey, projectKey, issueKey } = inquiry;
      return `(
        ${p(randomUUID())}, ${p(tenantId)}, ${p(spaceKey)}, ${p(projectKey)},
        ${p(issueKey)}, ${p([tenantId, spaceKey, projectKey, issueKey].join(":"))},
        ${p(JSON.stringify(inquiry.productIds))}::jsonb, 'company',
        ${p(inquiry.githubTarget.provider)}, ${p(inquiry.githubTarget.repository)},
        ${p(inquiry.title)}, ${p(inquiry.body)}, '', $1,
        'pending', 'none', 'classification_pending', '[]'::jsonb,
        'InquiryAccepted.v1', $2::timestamptz
      )`;
    });
    const result = await this.pool.query(
      `INSERT INTO inquiries (
         inquiry_id, tenant_id, space_key, project_key, issue_key, natural_key,
         product_ids, share_scope, github_provider, github_repository,
         title, body, source_url, created_by,
         classification_status, label_confirmation_status, state, labels,
         schema_version, created_at
       ) VALUES ${rows.join(",")}
       ON CONFLICT DO NOTHING
       RETURNING inquiry_id`,
      params,
    );
    return result.rows.length;
  }

  async queueClassification(
    input: Parameters<IntakeWorkerRepository["queueClassification"]>[0],
  ): Promise<number> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      let queued = 0;
      for (const inquiryId of input.inquiryIds) {
        // The row lock makes a second click wait, then find the event below.
        const locked = await client.query(
          `SELECT inquiry_id FROM inquiries
           WHERE inquiry_id = $1 AND classification_status = 'pending'
           FOR UPDATE`,
          [inquiryId],
        );
        if (
          locked.rows.length === 0 ||
          (await getOutboxForInquiry(client, inquiryId))
        ) {
          continue;
        }
        const inquiry = await getInquiryById(client, inquiryId);
        if (!inquiry) continue;
        await client.query(
          `INSERT INTO outbox_events (
             outbox_id, event_type, aggregate_id, payload, state, version, created_at
           ) VALUES ($1,'InquiryAccepted.v1',$2,$3::jsonb,'pending',1,$4::timestamptz)`,
          [
            randomUUID(),
            inquiryId,
            JSON.stringify(
              buildInquiryAcceptedPayload({
                inquiry,
                correlationId: input.correlationId,
                now: input.now,
              }),
            ),
            input.now,
          ],
        );
        queued += 1;
      }
      await client.query("COMMIT");
      return queued;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async prepareExternalLinkCreating(input: {
    inquiry: InquiryRecord;
    marker: string;
    correlationId: string;
    now: string;
  }): Promise<
    | { outcome: "prepared"; link: ExternalLinkRecord }
    | { outcome: "already_linked"; link: ExternalLinkRecord }
    | { outcome: "reconciling"; link: ExternalLinkRecord }
  > {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await getLinkByInquiry(client, input.inquiry.inquiryId);
      if (existing?.state === "linked") {
        await client.query("COMMIT");
        return { outcome: "already_linked", link: existing };
      }
      if (
        existing?.state === "reconciliation_required" ||
        existing?.state === "creating"
      ) {
        await client.query("COMMIT");
        return { outcome: "reconciling", link: existing };
      }

      const naturalKey = `github:${input.inquiry.githubTarget.repository}:${input.inquiry.inquiryId}`;
      let link: ExternalLinkRecord;
      if (existing) {
        const updated = await client.query<LinkRow>(
          `UPDATE external_links
           SET state = 'creating',
               marker = $2,
               version = version + 1,
               updated_at = $3::timestamptz
           WHERE link_id = $1
             AND version = $4
           RETURNING *`,
          [existing.linkId, input.marker, input.now, existing.version],
        );
        const row = updated.rows[0];
        if (!row) {
          await client.query("ROLLBACK");
          const latest = await getLinkByInquiry(client, input.inquiry.inquiryId);
          if (latest?.state === "linked") {
            return { outcome: "already_linked", link: latest };
          }
          if (latest) {
            return { outcome: "reconciling", link: latest };
          }
          throw new Error("failed to prepare external link");
        }
        link = mapLink(row);
      } else {
        link = {
          linkId: randomUUID(),
          naturalKey,
          inquiryId: input.inquiry.inquiryId,
          provider: "github",
          repository: input.inquiry.githubTarget.repository,
          state: "creating",
          marker: input.marker,
          externalNumber: null,
          externalUrl: null,
          version: 1,
          createdAt: input.now,
          updatedAt: input.now,
        };
        await client.query(
          `INSERT INTO external_links (
             link_id, natural_key, inquiry_id, provider, repository, state, marker,
             external_number, external_url, version, created_at, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::timestamptz,$12::timestamptz)`,
          [
            link.linkId,
            link.naturalKey,
            link.inquiryId,
            link.provider,
            link.repository,
            link.state,
            link.marker,
            link.externalNumber,
            link.externalUrl,
            link.version,
            link.createdAt,
            link.updatedAt,
          ],
        );
      }

      await insertTransition(client, {
        transitionId: randomUUID(),
        objectType: "ExternalLink",
        objectId: link.linkId,
        from: existing?.state ?? "not_started",
        to: "creating",
        actor: "system:worker",
        correlationId: input.correlationId,
        createdAt: input.now,
      });

      await client.query("COMMIT");
      return { outcome: "prepared", link };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // ignore
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async finalizeExternalLink(input: {
    linkId: string;
    version: number;
    externalNumber: number;
    externalUrl: string;
    correlationId: string;
    now: string;
  }): Promise<ExternalLinkRecord | null> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const updated = await client.query<LinkRow>(
        `UPDATE external_links
         SET state = 'linked',
             external_number = $2,
             external_url = $3,
             version = version + 1,
             updated_at = $4::timestamptz
         WHERE link_id = $1
           AND version = $5
         RETURNING *`,
        [
          input.linkId,
          input.externalNumber,
          input.externalUrl,
          input.now,
          input.version,
        ],
      );
      const row = updated.rows[0];
      if (!row) {
        await client.query("COMMIT");
        return null;
      }
      await insertTransition(client, {
        transitionId: randomUUID(),
        objectType: "ExternalLink",
        objectId: input.linkId,
        from: "creating",
        to: "linked",
        actor: "system:worker",
        correlationId: input.correlationId,
        createdAt: input.now,
      });
      await client.query("COMMIT");
      return mapLink(row);
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // ignore
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async markExternalLinkReconciliation(input: {
    linkId: string;
    version: number;
    correlationId: string;
    now: string;
  }): Promise<ExternalLinkRecord | null> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query<LinkRow>(
        `SELECT * FROM external_links WHERE link_id = $1`,
        [input.linkId],
      );
      const currentRow = current.rows[0];
      if (!currentRow || Number(currentRow.version) !== input.version) {
        await client.query("COMMIT");
        return null;
      }
      const updated = await client.query<LinkRow>(
        `UPDATE external_links
         SET state = 'reconciliation_required',
             version = version + 1,
             updated_at = $2::timestamptz
         WHERE link_id = $1
           AND version = $3
         RETURNING *`,
        [input.linkId, input.now, input.version],
      );
      const row = updated.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return null;
      }
      await insertTransition(client, {
        transitionId: randomUUID(),
        objectType: "ExternalLink",
        objectId: input.linkId,
        from: currentRow.state,
        to: "reconciliation_required",
        actor: "system:worker",
        correlationId: input.correlationId,
        createdAt: input.now,
      });
      await client.query("COMMIT");
      return mapLink(row);
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // ignore
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async completeFetchJob(input: {
    jobId: string;
    version: number;
    now: string;
    correlationId: string;
  }): Promise<IntakeJobRecord | null> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const current = await getJobRow(client, input.jobId);
      if (!current || current.version !== input.version) {
        await client.query("COMMIT");
        return null;
      }

      const updated = await client.query<JobRow>(
        `UPDATE intake_jobs
         SET state = 'succeeded',
             version = version + 1,
             lease_owner = NULL,
             lease_until = NULL,
             next_attempt_at = NULL,
             updated_at = $2::timestamptz
         WHERE job_id = $1
           AND version = $3
         RETURNING *`,
        [input.jobId, input.now, input.version],
      );
      const row = updated.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return null;
      }

      await insertTransition(client, {
        transitionId: randomUUID(),
        objectType: "IntakeJob",
        objectId: input.jobId,
        from: current.state,
        to: "succeeded",
        actor: current.leaseOwner ?? "system:worker",
        correlationId: input.correlationId,
        createdAt: input.now,
      });

      await client.query("COMMIT");
      return mapJob(row);
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // ignore
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async failFetchJob(input: {
    jobId: string;
    version: number;
    now: string;
    correlationId: string;
    category: WorkerFailureCategory;
    nextState: "retry_wait" | "poison";
    nextAttemptAt?: string;
  }): Promise<IntakeJobRecord | null> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const current = await getJobRow(client, input.jobId);
      if (!current || current.version !== input.version) {
        await client.query("COMMIT");
        return null;
      }

      const nextAttemptAt =
        input.nextState === "retry_wait" ? (input.nextAttemptAt ?? null) : null;
      const transportState = input.nextState === "retry_wait" ? "pending" : null;
      const clearTransportLease = input.nextState === "retry_wait";
      const updated = await client.query<JobRow>(
        `UPDATE intake_jobs
         SET state = $2,
             version = version + 1,
             last_error_category = $3,
             lease_owner = NULL,
             lease_until = NULL,
             next_attempt_at = $4::timestamptz,
             transport_state = COALESCE($5, transport_state),
             transport_lease_owner = CASE WHEN $8 THEN NULL ELSE transport_lease_owner END,
             transport_lease_until = CASE WHEN $8 THEN NULL ELSE transport_lease_until END,
             updated_at = $6::timestamptz
         WHERE job_id = $1
           AND version = $7
         RETURNING *`,
        [
          input.jobId,
          input.nextState,
          input.category,
          nextAttemptAt,
          transportState,
          input.now,
          input.version,
          clearTransportLease,
        ],
      );
      const row = updated.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return null;
      }

      await insertTransition(client, {
        transitionId: randomUUID(),
        objectType: "IntakeJob",
        objectId: input.jobId,
        from: current.state,
        to: input.nextState,
        actor: current.leaseOwner ?? "system:worker",
        correlationId: input.correlationId,
        createdAt: input.now,
      });

      await client.query("COMMIT");
      return mapJob(row);
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // ignore
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async listJobsForTransport(input: {
    now: string;
    limit?: number;
  }): Promise<IntakeJobRecord[]> {
    const limit = input.limit ?? 50;
    const result = await this.pool.query<JobRow>(
      `SELECT *
       FROM intake_jobs
       WHERE COALESCE(transport_state, 'pending') = 'pending'
         AND state IN ('queued', 'retry_wait')
         AND (transport_lease_until IS NULL OR transport_lease_until <= $1::timestamptz)
       ORDER BY created_at ASC
       LIMIT $2`,
      [input.now, limit],
    );
    return result.rows.map(mapJob);
  }

  async claimJobsForTransport(input: {
    relayId: string;
    now: string;
    leaseMs: number;
    limit?: number;
  }): Promise<IntakeJobRecord[]> {
    const limit = input.limit ?? 50;
    const leaseUntil = new Date(Date.parse(input.now) + input.leaseMs).toISOString();
    // Re-queue jobs that were marked delivered but never claimed by a worker.
    const strandedCutoff = new Date(
      Date.parse(input.now) - 60_000,
    ).toISOString();
    await this.pool.query(
      `UPDATE intake_jobs
       SET transport_state = 'pending',
           transport_lease_owner = NULL,
           transport_lease_until = NULL,
           version = version + 1,
           updated_at = $1::timestamptz
       WHERE COALESCE(transport_state, 'pending') = 'delivered'
         AND state IN ('queued', 'retry_wait')
         AND attempts = 0
         AND updated_at <= $2::timestamptz`,
      [input.now, strandedCutoff],
    );
    const candidates = await this.listJobsForTransport({
      now: input.now,
      limit,
    });
    const claimed: IntakeJobRecord[] = [];

    for (const candidate of candidates) {
      const updated = await this.pool.query<JobRow>(
        `UPDATE intake_jobs
         SET transport_lease_owner = $2,
             transport_lease_until = $3::timestamptz,
             version = version + 1,
             updated_at = $4::timestamptz
         WHERE job_id = $1
           AND version = $5
           AND COALESCE(transport_state, 'pending') = 'pending'
           AND state IN ('queued', 'retry_wait')
           AND (transport_lease_until IS NULL OR transport_lease_until <= $4::timestamptz)
         RETURNING *`,
        [
          candidate.jobId,
          input.relayId,
          leaseUntil,
          input.now,
          candidate.version,
        ],
      );
      const row = updated.rows[0];
      if (row) {
        claimed.push(mapJob(row));
      }
    }

    return claimed;
  }

  async releaseJobTransportLease(input: {
    jobId: string;
    version: number;
    relayId: string;
    now: string;
  }): Promise<IntakeJobRecord | null> {
    const updated = await this.pool.query<JobRow>(
      `UPDATE intake_jobs
       SET transport_lease_owner = NULL,
           transport_lease_until = NULL,
           version = version + 1,
           updated_at = $2::timestamptz
       WHERE job_id = $1
         AND version = $3
         AND transport_lease_owner = $4
       RETURNING *`,
      [input.jobId, input.now, input.version, input.relayId],
    );
    return updated.rows[0] ? mapJob(updated.rows[0]) : null;
  }

  async markJobTransportDelivered(input: {
    jobId: string;
    version: number;
    now: string;
    relayId?: string;
  }): Promise<IntakeJobRecord | null> {
    const updated = await this.pool.query<JobRow>(
      `UPDATE intake_jobs
       SET transport_state = 'delivered',
           transport_lease_owner = NULL,
           transport_lease_until = NULL,
           version = version + 1,
           updated_at = $2::timestamptz
       WHERE job_id = $1
         AND version = $3
         AND COALESCE(transport_state, 'pending') = 'pending'
         AND ($4::text IS NULL OR transport_lease_owner IS NULL OR transport_lease_owner = $4)
       RETURNING *`,
      [input.jobId, input.now, input.version, input.relayId ?? null],
    );
    const row = updated.rows[0];
    if (row) {
      return mapJob(row);
    }
    const current = await getJobRow(this.pool, input.jobId);
    if (current?.transportState === "delivered") {
      return current;
    }
    return null;
  }

  async claimOutboxEventsForTransport(input: {
    relayId: string;
    now: string;
    leaseMs: number;
    limit?: number;
  }): Promise<OutboxEventRecord[]> {
    const limit = input.limit ?? 50;
    const leaseUntil = new Date(Date.parse(input.now) + input.leaseMs).toISOString();
    const candidates = await this.pool.query<OutboxRow>(
      `SELECT *
       FROM outbox_events
       WHERE state = 'pending'
         AND (lease_until IS NULL OR lease_until <= $1::timestamptz)
       ORDER BY created_at ASC
       LIMIT $2`,
      [input.now, limit],
    );
    const claimed: OutboxEventRecord[] = [];

    for (const candidate of candidates.rows) {
      const updated = await this.pool.query<OutboxRow>(
        `UPDATE outbox_events
         SET lease_owner = $2,
             lease_until = $3::timestamptz,
             version = COALESCE(version, 1) + 1
         WHERE outbox_id = $1
           AND COALESCE(version, 1) = $4
           AND state = 'pending'
           AND (lease_until IS NULL OR lease_until <= $5::timestamptz)
         RETURNING *`,
        [
          candidate.outbox_id,
          input.relayId,
          leaseUntil,
          Number(candidate.version ?? 1),
          input.now,
        ],
      );
      const row = updated.rows[0];
      if (row) {
        claimed.push(mapOutbox(row));
      }
    }

    return claimed;
  }

  async releaseOutboxEventLease(input: {
    outboxId: string;
    version: number;
    relayId: string;
    now: string;
  }): Promise<OutboxEventRecord | null> {
    void input.now;
    const updated = await this.pool.query<OutboxRow>(
      `UPDATE outbox_events
       SET lease_owner = NULL,
           lease_until = NULL,
           version = version + 1
       WHERE outbox_id = $1
         AND version = $2
         AND lease_owner = $3
       RETURNING *`,
      [input.outboxId, input.version, input.relayId],
    );
    return updated.rows[0] ? mapOutbox(updated.rows[0]) : null;
  }

  async markOutboxEventDelivered(input: {
    outboxId: string;
    version: number;
    now: string;
    relayId?: string;
  }): Promise<OutboxEventRecord | null> {
    void input.now;
    const updated = await this.pool.query<OutboxRow>(
      `UPDATE outbox_events
       SET state = 'delivered',
           lease_owner = NULL,
           lease_until = NULL,
           version = version + 1
       WHERE outbox_id = $1
         AND version = $2
         AND state = 'pending'
         AND ($3::text IS NULL OR lease_owner IS NULL OR lease_owner = $3)
       RETURNING *`,
      [input.outboxId, input.version, input.relayId ?? null],
    );
    const row = updated.rows[0];
    if (row) {
      return mapOutbox(row);
    }
    const current = await getOutboxById(this.pool, input.outboxId);
    if (current?.state === "delivered") {
      return current;
    }
    return null;
  }

  async applyInquiryClassification(input: {
    inquiryId: string;
    labels: InquiryLabelAssignment[];
    classificationStatus: "classified" | "failed";
    correlationId: string;
    now: string;
    force?: boolean;
    /** Apply only if the inquiry is unchanged since it was read. */
    expectedUpdatedAt?: string;
  }): Promise<
    | { outcome: "applied"; inquiry: InquiryRecord }
    | { outcome: "already_classified"; inquiry: InquiryRecord }
    | { outcome: "conflict"; inquiry: InquiryRecord }
    | { outcome: "not_found" }
  > {
    const nextState =
      input.classificationStatus === "classified"
        ? "classified"
        : "classification_failed";
    const confirmation =
      input.classificationStatus === "classified" ? "proposed" : "none";
    const updated = input.force
      ? await this.pool.query<InquiryRow>(
          `UPDATE inquiries
           SET labels = $2::jsonb,
               classification_status = $3,
               label_confirmation_status = $4,
               state = $5,
               updated_at = $6::timestamptz
           WHERE inquiry_id = $1
             AND ($7::timestamptz IS NULL OR updated_at = $7::timestamptz)
           RETURNING *`,
          [
            input.inquiryId,
            JSON.stringify(input.labels),
            input.classificationStatus,
            confirmation,
            nextState,
            input.now,
            input.expectedUpdatedAt ?? null,
          ],
        )
      : await this.pool.query<InquiryRow>(
          `UPDATE inquiries
           SET labels = $2::jsonb,
               classification_status = $3,
               label_confirmation_status = $4,
               state = $5,
               updated_at = $6::timestamptz
           WHERE inquiry_id = $1
             AND classification_status = 'pending'
           RETURNING *`,
          [
            input.inquiryId,
            JSON.stringify(input.labels),
            input.classificationStatus,
            confirmation,
            nextState,
            input.now,
          ],
        );
    if (updated.rows[0]) {
      const inquiry = mapInquiry(updated.rows[0]);
      await insertTransition(this.pool, {
        transitionId: randomUUID(),
        objectType: "Inquiry",
        objectId: inquiry.inquiryId,
        from: input.force ? "reclassify_requested" : "classification_pending",
        to: nextState,
        actor: input.force ? "system:reclassify" : "system:classify",
        correlationId: input.correlationId,
        createdAt: input.now,
      });
      return { outcome: "applied", inquiry };
    }

    const current = await getInquiryById(this.pool, input.inquiryId);
    if (!current) {
      return { outcome: "not_found" };
    }
    if (input.force) {
      return { outcome: "conflict", inquiry: current };
    }
    if (current.classificationStatus === "classified") {
      return { outcome: "already_classified", inquiry: current };
    }
    // Concurrent apply lost the race but status is no longer pending —
    // treat non-classified leftovers as already handled for S1 idempotency.
    return { outcome: "already_classified", inquiry: current };
  }

  async confirmInquiryLabels(input: {
    inquiryId: string;
    actor: string;
    labels?: InquiryLabelAssignment[];
    correlationId: string;
    now: string;
  }): Promise<
    | {
        outcome: "confirmed";
        inquiry: InquiryRecord;
        proposed: InquiryLabelAssignment[];
      }
    | { outcome: "already_confirmed"; inquiry: InquiryRecord }
    | { outcome: "not_proposed"; inquiry: InquiryRecord }
    | { outcome: "not_found" }
  > {
    const current = await getInquiryById(this.pool, input.inquiryId);
    if (!current) {
      return { outcome: "not_found" };
    }
    if (current.labelConfirmationStatus === "confirmed") {
      return { outcome: "already_confirmed", inquiry: current };
    }
    if (current.labelConfirmationStatus !== "proposed") {
      return { outcome: "not_proposed", inquiry: current };
    }

    const labels = input.labels ?? current.labels;
    const updated = await this.pool.query<InquiryRow>(
      `UPDATE inquiries
       SET labels = $2::jsonb,
           label_confirmation_status = 'confirmed',
           state = 'labels_confirmed',
           updated_at = $3::timestamptz
       WHERE inquiry_id = $1
         AND label_confirmation_status = 'proposed'
       RETURNING *`,
      [input.inquiryId, JSON.stringify(labels), input.now],
    );
    if (!updated.rows[0]) {
      const raced = await getInquiryById(this.pool, input.inquiryId);
      if (!raced) {
        return { outcome: "not_found" };
      }
      if (raced.labelConfirmationStatus === "confirmed") {
        return { outcome: "already_confirmed", inquiry: raced };
      }
      return { outcome: "not_proposed", inquiry: raced };
    }

    const inquiry = mapInquiry(updated.rows[0]);
    await insertTransition(this.pool, {
      transitionId: randomUUID(),
      objectType: "Inquiry",
      objectId: inquiry.inquiryId,
      from: current.state,
      to: "labels_confirmed",
      actor: input.actor,
      correlationId: input.correlationId,
      createdAt: input.now,
    });
    return { outcome: "confirmed", inquiry, proposed: current.labels };
  }
}
