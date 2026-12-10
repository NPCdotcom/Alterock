export type AuditCategory =
  | "state"
  | "decision"
  | "side_effect"
  | "failure"
  | "retry";

export type AuditRecord = {
  auditId: string;
  tenantId: string;
  inquiryId: string;
  correlationId: string;
  category: AuditCategory;
  action: string;
  actor: string;
  objectType: string;
  objectId: string;
  productIds: string[];
  fromState?: string;
  toState?: string;
  detail?: Record<string, unknown>;
  createdAt: string;
};

export type AuditRepository = {
  append(record: Omit<AuditRecord, "auditId"> & { auditId?: string }): Promise<AuditRecord>;
  listByInquiry(input: {
    inquiryId: string;
    productId?: string;
  }): Promise<AuditRecord[]>;
};
