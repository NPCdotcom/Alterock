import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Backlog sends `X-Backlog-Signature` as hex HMAC-SHA256 of the raw body when a webhook secret is set.
 * Preferred: HMAC signature, then plain secret header.
 * Query `?secret=` is opt-in via `allowQuerySecret` (G3 shrinks query dependency).
 */
export function resolveWebhookAuthorization(input: {
  rawBody: string;
  configuredSecret: string;
  signatureHeader: string | null;
  plainSecretHeader: string | null;
  querySecret: string | null;
  /** When false, `?secret=` / `?token=` are ignored (default false for G3). */
  allowQuerySecret?: boolean;
}): { ok: true } | { ok: false; message: string } {
  if (input.signatureHeader) {
    const expected = createHmac("sha256", input.configuredSecret)
      .update(input.rawBody, "utf8")
      .digest("hex");
    const provided = input.signatureHeader.trim().toLowerCase();
    if (provided.length !== expected.length) {
      return { ok: false, message: "webhook signature mismatch" };
    }
    const a = Buffer.from(provided, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (!timingSafeEqual(a, b)) {
      return { ok: false, message: "webhook signature mismatch" };
    }
    return { ok: true };
  }

  if (input.plainSecretHeader) {
    if (input.plainSecretHeader !== input.configuredSecret) {
      return { ok: false, message: "webhook secret mismatch" };
    }
    return { ok: true };
  }

  if (input.allowQuerySecret && input.querySecret) {
    if (input.querySecret !== input.configuredSecret) {
      return { ok: false, message: "webhook secret mismatch" };
    }
    return { ok: true };
  }

  return {
    ok: false,
    message: input.allowQuerySecret
      ? "webhook secret mismatch"
      : "webhook authorization requires X-Backlog-Signature or secret header (query secret disabled)",
  };
}
