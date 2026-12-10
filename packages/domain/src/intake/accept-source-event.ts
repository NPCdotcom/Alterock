import { randomUUID } from "node:crypto";
import { deriveSourceEventKey } from "./derive-source-event-key.js";
import { resolveSourceRouting } from "./resolve-source-routing.js";
import type {
  IntakeReceipt,
  IntakeRepository,
  IntakeRuntimeConfig,
  RawBacklogWebhook,
} from "./types.js";
import { validateSourceEvent } from "./validate-source-event.js";

export async function acceptSourceEvent(input: {
  raw: RawBacklogWebhook;
  providedSecret: string | undefined;
  config: IntakeRuntimeConfig;
  repository: IntakeRepository;
  correlationId?: string;
  now?: string;
}): Promise<IntakeReceipt> {
  const validated = validateSourceEvent({
    raw: input.raw,
    providedSecret: input.providedSecret,
    config: input.config,
  });
  if (!validated.ok) {
    return {
      kind: "rejected",
      httpStatus: validated.httpStatus,
      category: validated.category,
      message: validated.message,
    };
  }

  const routing = resolveSourceRouting({
    event: validated.event,
    config: input.config,
  });
  if (!routing.ok) {
    return {
      kind: "rejected",
      httpStatus: routing.httpStatus,
      category: routing.category,
      message: routing.message,
    };
  }

  const sourceEventKey = deriveSourceEventKey(validated.event);
  const correlationId = input.correlationId ?? randomUUID();
  const now = input.now ?? new Date().toISOString();

  try {
    const result = await input.repository.acceptAtomic({
      event: validated.event,
      routing: routing.routing,
      sourceEventKey,
      correlationId,
      now,
    });

    if (result.outcome === "duplicate") {
      return {
        kind: "duplicate",
        httpStatus: 202,
        receiptId: result.record.receiptId,
        correlationId: result.record.correlationId,
        status: "duplicate",
        productIds: result.record.productIds,
        shareScope: result.record.shareScope,
        githubTarget: result.record.githubTarget,
        sourceEventKey: result.record.sourceEventKey,
      };
    }

    return {
      kind: "accepted",
      httpStatus: 202,
      receiptId: result.record.receiptId,
      correlationId: result.record.correlationId,
      status: "accepted",
      productIds: result.record.productIds,
      shareScope: result.record.shareScope,
      githubTarget: result.record.githubTarget,
      sourceEventKey: result.record.sourceEventKey,
    };
  } catch {
    return {
      kind: "unavailable",
      httpStatus: 503,
      category: "transient_dependency",
      message: "failed to persist intake receipt",
    };
  }
}
