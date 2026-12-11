import type { RawBacklogWebhook } from "./types.js";

/** Backlog activity type: Issue Created */
const BACKLOG_ISSUE_CREATED = 1;

export type NormalizeBacklogWebhookResult =
  | { kind: "normalized"; raw: RawBacklogWebhook }
  | { kind: "ignored"; reason: string }
  | { kind: "invalid"; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Accept simplified Alterock payload or native Backlog webhook JSON.
 * Native shape: { type, project.projectKey, content.key_id/summary/description, ... }
 */
export function normalizeBacklogWebhook(
  input: unknown,
  options: { defaultSpaceKey: string },
): NormalizeBacklogWebhookResult {
  if (!isRecord(input)) {
    return { kind: "invalid", message: "body must be a JSON object" };
  }

  // Simplified Alterock contract (spaceKey + issueKey + title).
  if (typeof input.spaceKey === "string" && typeof input.issueKey === "string") {
    return {
      kind: "normalized",
      raw: {
        tenantId: typeof input.tenantId === "string" ? input.tenantId : undefined,
        spaceKey: input.spaceKey,
        projectKey: typeof input.projectKey === "string" ? input.projectKey : undefined,
        issueKey: input.issueKey,
        eventType: typeof input.eventType === "string" ? input.eventType : "issue.created",
        notificationId:
          typeof input.notificationId === "string" ? input.notificationId : undefined,
        title: typeof input.title === "string" ? input.title : undefined,
        body: typeof input.body === "string" ? input.body : "",
        createdAt: typeof input.createdAt === "string" ? input.createdAt : undefined,
      },
    };
  }

  // Native Backlog webhook.
  if (!("type" in input) || !isRecord(input.project) || !isRecord(input.content)) {
    return {
      kind: "invalid",
      message: "unrecognized webhook payload (need Alterock fields or native Backlog shape)",
    };
  }

  const type = input.type;
  if (type !== BACKLOG_ISSUE_CREATED) {
    return { kind: "ignored", reason: `unsupported backlog activity type: ${String(type)}` };
  }

  const projectKey =
    typeof input.project.projectKey === "string" ? input.project.projectKey.trim() : "";
  const keyId = input.content.key_id;
  const summary =
    typeof input.content.summary === "string" ? input.content.summary.trim() : "";
  const description =
    typeof input.content.description === "string" ? input.content.description : "";

  if (!projectKey || (typeof keyId !== "number" && typeof keyId !== "string") || !summary) {
    return {
      kind: "invalid",
      message: "native backlog webhook missing projectKey, content.key_id, or content.summary",
    };
  }

  const issueKey = `${projectKey}-${String(keyId)}`;
  const notificationId =
    typeof input.id === "number" || typeof input.id === "string"
      ? String(input.id)
      : undefined;
  const createdAt = typeof input.created === "string" ? input.created : undefined;

  return {
    kind: "normalized",
    raw: {
      spaceKey: options.defaultSpaceKey,
      projectKey,
      issueKey,
      eventType: "issue.created",
      notificationId,
      title: summary,
      body: description,
      createdAt,
    },
  };
}
