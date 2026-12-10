import type { ValidatedSourceEvent } from "./types.js";

export function deriveSourceEventKey(event: ValidatedSourceEvent): string {
  if (event.notificationId && event.notificationId.trim().length > 0) {
    return `nid:${event.tenantId}:${event.notificationId.trim()}`;
  }

  return [
    "fp",
    event.tenantId,
    event.spaceKey,
    event.projectKey,
    event.issueKey,
    event.eventType,
  ].join(":");
}
