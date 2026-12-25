/**
 * Azure Storage Queue triggers may deliver JSON as object, string, Buffer,
 * Uint8Array, or still-base64 text depending on host/runtime.
 */
export function parseQueueMessage<T extends Record<string, unknown>>(
  queueItem: unknown,
): T {
  if (queueItem == null) {
    throw new Error("queue message is empty");
  }

  if (typeof queueItem === "string") {
    return parseJsonText(queueItem) as T;
  }

  if (isByteSource(queueItem)) {
    return parseJsonText(bytesToUtf8(queueItem)) as T;
  }

  if (isBufferJson(queueItem)) {
    return parseJsonText(Buffer.from(queueItem.data).toString("utf8")) as T;
  }

  if (typeof queueItem === "object") {
    const record = queueItem as Record<string, unknown>;
    if (
      typeof record.jobId === "string" ||
      typeof record.outboxId === "string" ||
      (typeof record.schemaVersion === "string" &&
        typeof record.inquiryId === "string")
    ) {
      return record as T;
    }
    // Avoid treating opaque host objects as messages.
    throw new Error(
      `unsupported queue message object keys: ${Object.keys(record).slice(0, 8).join(",")}`,
    );
  }

  throw new Error(`unsupported queue message type: ${typeof queueItem}`);
}

function parseJsonText(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error("queue message string is empty");
  }

  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    // Some hosts leave the SDK base64 payload intact.
    try {
      const decoded = Buffer.from(trimmed, "base64").toString("utf8").trim();
      return JSON.parse(decoded) as Record<string, unknown>;
    } catch {
      throw new Error("queue message is not valid JSON");
    }
  }
}

function isByteSource(
  value: unknown,
): value is Buffer | Uint8Array | ArrayBuffer {
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(value)) {
    return true;
  }
  if (value instanceof Uint8Array) {
    return true;
  }
  if (value instanceof ArrayBuffer) {
    return true;
  }
  return false;
}

function bytesToUtf8(value: Buffer | Uint8Array | ArrayBuffer): string {
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(value)) {
    return value.toString("utf8");
  }
  if (value instanceof ArrayBuffer) {
    return Buffer.from(value).toString("utf8");
  }
  return Buffer.from(value).toString("utf8");
}

function isBufferJson(
  value: unknown,
): value is { type: "Buffer"; data: number[] } {
  if (typeof value !== "object" || value == null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return record.type === "Buffer" && Array.isArray(record.data);
}
