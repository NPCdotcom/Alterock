import {
  ListAuditRecordsResponseSchema,
  type ListAuditRecordsResponse,
} from "@alterock/contracts";
import {
  listAuditRecords,
  type AuditRecord,
  type AuditRepository,
  type IntakeWorkerRepository,
} from "@alterock/domain";

export type AuditHandlerDeps = {
  audits: AuditRepository;
  inquiries: IntakeWorkerRepository;
};

function toAuditView(record: AuditRecord) {
  return {
    auditId: record.auditId,
    tenantId: record.tenantId,
    inquiryId: record.inquiryId,
    correlationId: record.correlationId,
    category: record.category,
    action: record.action,
    actor: record.actor,
    objectType: record.objectType,
    objectId: record.objectId,
    productIds: record.productIds,
    fromState: record.fromState,
    toState: record.toState,
    detail: record.detail,
    createdAt: record.createdAt,
  };
}

export async function handleListAuditForInquiry(
  inquiryId: string,
  deps: AuditHandlerDeps,
  query?: { productId?: string },
): Promise<
  | { status: 200; body: ListAuditRecordsResponse }
  | {
      status: 400 | 404;
      body: { error: string; category: string; message: string };
    }
> {
  if (!inquiryId?.trim()) {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: "inquiryId is required",
      },
    };
  }

  const inquiry = await deps.inquiries.getInquiry(inquiryId);
  if (!inquiry) {
    return {
      status: 404,
      body: {
        error: "not_found",
        category: "not_found",
        message: `inquiry not found: ${inquiryId}`,
      },
    };
  }

  const result = await listAuditRecords({
    inquiryId,
    productId: query?.productId,
    repository: deps.audits,
  });
  if (result.kind === "rejected") {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: result.reason,
      },
    };
  }

  return {
    status: 200,
    body: ListAuditRecordsResponseSchema.parse({
      inquiryId,
      productId: query?.productId,
      records: result.records.map(toAuditView),
    }),
  };
}
