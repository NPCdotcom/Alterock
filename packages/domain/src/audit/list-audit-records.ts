import type { AuditRecord, AuditRepository } from "./types.js";

export type ListAuditRecordsResult =
  | { kind: "listed"; records: AuditRecord[] }
  | { kind: "rejected"; reason: string };

export async function listAuditRecords(input: {
  inquiryId: string;
  productId?: string;
  repository: AuditRepository;
}): Promise<ListAuditRecordsResult> {
  if (!input.inquiryId?.trim()) {
    return { kind: "rejected", reason: "inquiryId is required" };
  }
  const records = await input.repository.listByInquiry({
    inquiryId: input.inquiryId.trim(),
    productId: input.productId?.trim() || undefined,
  });
  return { kind: "listed", records };
}
