import assert from "node:assert/strict";
import test from "node:test";
import { inquiryIdempotencyKey } from "./index.js";

test("inquiryIdempotencyKey is stable for the same backlog issue", () => {
  const a = inquiryIdempotencyKey("alterbooth", "SUPPORT", "SUPPORT-12");
  const b = inquiryIdempotencyKey("alterbooth", "SUPPORT", "SUPPORT-12");
  assert.equal(a, b);
  assert.equal(a, "alterbooth:SUPPORT:SUPPORT-12");
});
