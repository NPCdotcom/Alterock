import type { IntakeRuntimeConfig, RawBacklogWebhook, ValidatedSourceEvent } from "./types.js";

export type ValidateSourceEventResult =
  | { ok: true; event: ValidatedSourceEvent }
  | { ok: false; httpStatus: 400 | 401; category: "invalid_input" | "unauthorized_source"; message: string };

export function validateSourceEvent(input: {
  raw: RawBacklogWebhook;
  providedSecret: string | undefined;
  config: IntakeRuntimeConfig;
}): ValidateSourceEventResult {
  if (!input.providedSecret || input.providedSecret !== input.config.webhookSecret) {
    return {
      ok: false,
      httpStatus: 401,
      category: "unauthorized_source",
      message: "webhook secret mismatch",
    };
  }

  const tenantId = input.raw.tenantId?.trim() || input.config.tenantId;
  const spaceKey = input.raw.spaceKey?.trim();
  const projectKey = input.raw.projectKey?.trim();
  const issueKey = input.raw.issueKey?.trim();
  const eventType = input.raw.eventType?.trim() || "issue.created";
  const title = input.raw.title?.trim();

  if (!spaceKey || !projectKey || !issueKey || !title) {
    return {
      ok: false,
      httpStatus: 400,
      category: "invalid_input",
      message: "spaceKey, projectKey, issueKey, and title are required",
    };
  }

  if (eventType !== "issue.created") {
    return {
      ok: false,
      httpStatus: 400,
      category: "invalid_input",
      message: `unsupported eventType: ${eventType}`,
    };
  }

  return {
    ok: true,
    event: {
      tenantId,
      spaceKey,
      projectKey,
      issueKey,
      eventType,
      notificationId: input.raw.notificationId?.trim() || undefined,
      title,
      body: input.raw.body ?? "",
      createdAt: input.raw.createdAt,
    },
  };
}
