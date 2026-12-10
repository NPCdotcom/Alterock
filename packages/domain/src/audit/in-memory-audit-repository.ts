import { randomUUID } from "node:crypto";
import type { AuditRecord, AuditRepository } from "./types.js";

export class InMemoryAuditRepository implements AuditRepository {
  readonly records: AuditRecord[] = [];

  async append(
    input: Omit<AuditRecord, "auditId"> & { auditId?: string },
  ): Promise<AuditRecord> {
    const record: AuditRecord = {
      auditId: input.auditId ?? randomUUID(),
      tenantId: input.tenantId,
      inquiryId: input.inquiryId,
      correlationId: input.correlationId,
      category: input.category,
      action: input.action,
      actor: input.actor,
      objectType: input.objectType,
      objectId: input.objectId,
      productIds: [...input.productIds],
      fromState: input.fromState,
      toState: input.toState,
      detail: input.detail ? { ...input.detail } : undefined,
      createdAt: input.createdAt,
    };
    this.records.push(record);
    return this.#clone(record);
  }

  async listByInquiry(input: {
    inquiryId: string;
    productId?: string;
  }): Promise<AuditRecord[]> {
    return this.records
      .filter((record) => record.inquiryId === input.inquiryId)
      .filter((record) =>
        input.productId
          ? record.productIds.includes(input.productId)
          : true,
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((record) => this.#clone(record));
  }

  #clone(record: AuditRecord): AuditRecord {
    return {
      ...record,
      productIds: [...record.productIds],
      detail: record.detail ? { ...record.detail } : undefined,
    };
  }
}
