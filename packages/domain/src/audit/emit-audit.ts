import { appendAuditRecord } from "./append-audit-record.js";
import type { AuditCategory, AuditRepository } from "./types.js";

/** Fire-and-forget style append used by domain factors. Ignores when repo absent. */
export async function emitAudit(input: {
  auditRepository?: AuditRepository;
  tenantId: string;
  inquiryId: string;
  correlationId: string;
  category: AuditCategory;
  action: string;
  actor: string;
  objectType: string;
  objectId: string;
  productIds?: string[];
  fromState?: string;
  toState?: string;
  detail?: Record<string, unknown>;
  now?: string;
}): Promise<void> {
  if (!input.auditRepository) {
    return;
  }
  await appendAuditRecord({
    tenantId: input.tenantId,
    inquiryId: input.inquiryId,
    correlationId: input.correlationId,
    category: input.category,
    action: input.action,
    actor: input.actor,
    objectType: input.objectType,
    objectId: input.objectId,
    productIds: input.productIds,
    fromState: input.fromState,
    toState: input.toState,
    detail: input.detail,
    repository: input.auditRepository,
    now: input.now,
  });
}
