import type {
  InquiryAcceptedQueueMessage,
  InquiryRecord,
  IntakeWorkerRepository,
} from "../intake/types.js";
import type { LabelAssigner } from "./assign-labels.js";

export type ClassifyInquiryResult =
  | {
      kind: "classified";
      inquiry: InquiryRecord;
      created: boolean;
    }
  | { kind: "already_classified"; inquiry: InquiryRecord }
  | { kind: "not_found"; inquiryId: string }
  | { kind: "rejected"; reason: string };

export function resolveClassifyMessage(
  raw: unknown,
): InquiryAcceptedQueueMessage | { error: string } {
  if (!raw || typeof raw !== "object") {
    return { error: "message must be an object" };
  }
  const message = raw as Partial<InquiryAcceptedQueueMessage>;
  if (message.schemaVersion !== "InquiryAcceptedQueue.v1") {
    return { error: "unsupported schemaVersion" };
  }
  if (message.eventType !== "InquiryAccepted.v1") {
    return { error: "unsupported eventType" };
  }
  if (!message.inquiryId || typeof message.inquiryId !== "string") {
    return { error: "inquiryId is required" };
  }
  if (!message.outboxId || typeof message.outboxId !== "string") {
    return { error: "outboxId is required" };
  }
  return {
    outboxId: message.outboxId,
    eventType: "InquiryAccepted.v1",
    schemaVersion: "InquiryAcceptedQueue.v1",
    inquiryId: message.inquiryId,
  };
}

export async function processClassifyInquiry(input: {
  message: unknown;
  repository: IntakeWorkerRepository;
  assigner: LabelAssigner;
  correlationId?: string;
  now?: string;
}): Promise<ClassifyInquiryResult> {
  const resolved = resolveClassifyMessage(input.message);
  if ("error" in resolved) {
    return { kind: "rejected", reason: resolved.error };
  }

  const now = input.now ?? new Date().toISOString();
  const inquiry = await input.repository.getInquiry(resolved.inquiryId);
  if (!inquiry) {
    return { kind: "not_found", inquiryId: resolved.inquiryId };
  }
  if (inquiry.classificationStatus === "classified") {
    return { kind: "already_classified", inquiry };
  }

  const labels = await input.assigner.assignLabels({ inquiry });
  const applied = await input.repository.applyInquiryClassification({
    inquiryId: inquiry.inquiryId,
    labels,
    classificationStatus: "classified",
    correlationId: input.correlationId ?? resolved.outboxId,
    now,
  });

  if (applied.outcome === "not_found") {
    return { kind: "not_found", inquiryId: resolved.inquiryId };
  }
  if (applied.outcome === "already_classified") {
    return { kind: "already_classified", inquiry: applied.inquiry };
  }
  return {
    kind: "classified",
    inquiry: applied.inquiry,
    created: true,
  };
}
