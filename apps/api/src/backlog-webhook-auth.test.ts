import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { resolveWebhookAuthorization } from "./backlog-webhook-auth.js";

test("accepts plain secret header", () => {
  const result = resolveWebhookAuthorization({
    rawBody: "{}",
    configuredSecret: "dev-secret",
    signatureHeader: null,
    plainSecretHeader: "dev-secret",
    querySecret: null,
  });
  assert.equal(result.ok, true);
});

test("accepts query secret only when allowed", () => {
  const denied = resolveWebhookAuthorization({
    rawBody: "{}",
    configuredSecret: "dev-secret",
    signatureHeader: null,
    plainSecretHeader: null,
    querySecret: "dev-secret",
    allowQuerySecret: false,
  });
  assert.equal(denied.ok, false);

  const allowed = resolveWebhookAuthorization({
    rawBody: "{}",
    configuredSecret: "dev-secret",
    signatureHeader: null,
    plainSecretHeader: null,
    querySecret: "dev-secret",
    allowQuerySecret: true,
  });
  assert.equal(allowed.ok, true);
});

test("accepts backlog hmac signature", () => {
  const body = '{"type":1}';
  const secret = "dev-secret";
  const signature = createHmac("sha256", secret).update(body, "utf8").digest("hex");
  const result = resolveWebhookAuthorization({
    rawBody: body,
    configuredSecret: secret,
    signatureHeader: signature,
    plainSecretHeader: null,
    querySecret: null,
  });
  assert.equal(result.ok, true);
});

test("rejects bad signature", () => {
  const result = resolveWebhookAuthorization({
    rawBody: "{}",
    configuredSecret: "dev-secret",
    signatureHeader: "deadbeef",
    plainSecretHeader: null,
    querySecret: null,
  });
  assert.equal(result.ok, false);
});
