import type { AuditRecord, AuditRepository } from "./types.js";

export type AppendAuditRecordResult =
  | { kind: "appended"; record: AuditRecord }
  | { kind: "rejected"; reason: string };

export async function appendAuditRecord(input: {
  tenantId: string;
  inquiryId: string;
  correlationId: string;
  category: AuditRecord["category"];
  action: string;
  actor: string;
  objectType: string;
  objectId: string;
  productIds?: string[];
  fromState?: string;
  toState?: string;
  detail?: Record<string, unknown>;
  repository: AuditRepository;
  now?: string;
}): Promise<AppendAuditRecordResult> {
  if (!input.tenantId?.trim()) {
    return { kind: "rejected", reason: "tenantId is required" };
  }
  if (!input.inquiryId?.trim()) {
    return { kind: "rejected", reason: "inquiryId is required" };
  }
  if (!input.correlationId?.trim()) {
    return { kind: "rejected", reason: "correlationId is required" };
  }
  if (!input.action?.trim()) {
    return { kind: "rejected", reason: "action is required" };
  }
  if (!input.actor?.trim()) {
    return { kind: "rejected", reason: "actor is required" };
  }
  if (!input.objectType?.trim() || !input.objectId?.trim()) {
    return { kind: "rejected", reason: "objectType and objectId are required" };
  }

  const now = input.now ?? new Date().toISOString();
  const record = await input.repository.append({
    tenantId: input.tenantId.trim(),
    inquiryId: input.inquiryId.trim(),
    correlationId: input.correlationId.trim(),
    category: input.category,
    action: input.action.trim(),
    actor: input.actor.trim(),
    objectType: input.objectType.trim(),
    objectId: input.objectId.trim(),
    productIds: [...new Set((input.productIds ?? []).map((id) => id.trim()).filter(Boolean))],
    fromState: input.fromState,
    toState: input.toState,
    detail: input.detail,
    createdAt: now,
  });
  return { kind: "appended", record };
}
