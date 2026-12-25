import assert from "node:assert/strict";
import test from "node:test";
import { parseQueueMessage } from "./parse-queue-message.js";

test("parses object passthrough", () => {
  const msg = parseQueueMessage<{ jobId: string }>({ jobId: "j1" });
  assert.equal(msg.jobId, "j1");
});

test("parses json string", () => {
  const msg = parseQueueMessage<{ jobId: string }>('{"jobId":"j2"}');
  assert.equal(msg.jobId, "j2");
});

test("parses buffer", () => {
  const msg = parseQueueMessage<{ jobId: string }>(
    Buffer.from('{"jobId":"j3"}', "utf8"),
  );
  assert.equal(msg.jobId, "j3");
});

test("parses uint8array", () => {
  const bytes = new TextEncoder().encode('{"jobId":"j4"}');
  const msg = parseQueueMessage<{ jobId: string }>(bytes);
  assert.equal(msg.jobId, "j4");
});

test("parses base64-wrapped json string", () => {
  const encoded = Buffer.from('{"jobId":"j5"}', "utf8").toString("base64");
  const msg = parseQueueMessage<{ jobId: string }>(encoded);
  assert.equal(msg.jobId, "j5");
});

test("parses buffer json shape", () => {
  const payload = Buffer.from('{"jobId":"j6"}', "utf8");
  const msg = parseQueueMessage<{ jobId: string }>({
    type: "Buffer",
    data: [...payload],
  });
  assert.equal(msg.jobId, "j6");
});

test("parses a reclassify object without jobId or outboxId", () => {
  const msg = parseQueueMessage<{ inquiryId: string }>({
    schemaVersion: "ReclassifyInquiryQueue.v1",
    inquiryId: "i1",
  });
  assert.equal(msg.inquiryId, "i1");
});
