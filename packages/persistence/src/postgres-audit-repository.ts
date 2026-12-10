import { randomUUID } from "node:crypto";
import type { AuditRecord, AuditRepository } from "@alterock/domain";
import type { Pool } from "pg";

type AuditRow = {
  audit_id: string;
  tenant_id: string;
  inquiry_id: string;
  correlation_id: string;
  category: AuditRecord["category"];
  action: string;
  actor: string;
  object_type: string;
  object_id: string;
  product_ids: unknown;
  from_state: string | null;
  to_state: string | null;
  detail: unknown;
  created_at: Date | string;
};

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function parseStringArray(value: unknown): string[] {
  const raw = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  return Array.isArray(raw) ? raw.map(String) : [];
}

function parseDetail(value: unknown): Record<string, unknown> | undefined {
  if (value == null) {
    return undefined;
  }
  const raw = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return undefined;
  }
  return raw as Record<string, unknown>;
}

function mapAudit(row: AuditRow): AuditRecord {
  return {
    auditId: row.audit_id,
    tenantId: row.tenant_id,
    inquiryId: row.inquiry_id,
    correlationId: row.correlation_id,
    category: row.category,
    action: row.action,
    actor: row.actor,
    objectType: row.object_type,
    objectId: row.object_id,
    productIds: parseStringArray(row.product_ids),
    fromState: row.from_state ?? undefined,
    toState: row.to_state ?? undefined,
    detail: parseDetail(row.detail),
    createdAt: toIso(row.created_at),
  };
}

export class PostgresAuditRepository implements AuditRepository {
  constructor(private readonly pool: Pool) {}

  async append(
    input: Omit<AuditRecord, "auditId"> & { auditId?: string },
  ): Promise<AuditRecord> {
    const auditId = input.auditId ?? randomUUID();
    const result = await this.pool.query<AuditRow>(
      `INSERT INTO audit_records (
         audit_id, tenant_id, inquiry_id, correlation_id, category, action, actor,
         object_type, object_id, product_ids, from_state, to_state, detail, created_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13::jsonb,$14::timestamptz
       )
       RETURNING *`,
      [
        auditId,
        input.tenantId,
        input.inquiryId,
        input.correlationId,
        input.category,
        input.action,
        input.actor,
        input.objectType,
        input.objectId,
        JSON.stringify(input.productIds),
        input.fromState ?? null,
        input.toState ?? null,
        input.detail ? JSON.stringify(input.detail) : null,
        input.createdAt,
      ],
    );
    return mapAudit(result.rows[0]!);
  }

  async listByInquiry(input: {
    inquiryId: string;
    productId?: string;
  }): Promise<AuditRecord[]> {
    const result = await this.pool.query<AuditRow>(
      `SELECT *
       FROM audit_records
       WHERE inquiry_id = $1
       ORDER BY created_at ASC`,
      [input.inquiryId],
    );
    const records = result.rows.map(mapAudit);
    if (!input.productId) {
      return records;
    }
    return records.filter((record) =>
      record.productIds.includes(input.productId!),
    );
  }
}
