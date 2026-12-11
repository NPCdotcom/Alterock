import assert from "node:assert/strict";
import test from "node:test";
import { normalizeBacklogWebhook } from "./normalize-backlog-webhook.js";

test("normalizeAlterockPayload", () => {
  const result = normalizeBacklogWebhook(
    {
      spaceKey: "npcdotcom",
      projectKey: "SIKUTTAR",
      issueKey: "SIKUTTAR-1",
      title: "hello",
    },
    { defaultSpaceKey: "npcdotcom" },
  );
  assert.equal(result.kind, "normalized");
  if (result.kind === "normalized") {
    assert.equal(result.raw.issueKey, "SIKUTTAR-1");
    assert.equal(result.raw.eventType, "issue.created");
  }
});

test("normalizeNativeIssueCreated", () => {
  const result = normalizeBacklogWebhook(
    {
      id: 99,
      type: 1,
      project: { projectKey: "SIKUTTAR", name: "Alterock Sikuttar Debug" },
      content: {
        key_id: 3,
        summary: "live webhook probe",
        description: "from backlog",
      },
      created: "2026-12-10T08:00:00Z",
    },
    { defaultSpaceKey: "npcdotcom" },
  );
  assert.equal(result.kind, "normalized");
  if (result.kind === "normalized") {
    assert.equal(result.raw.spaceKey, "npcdotcom");
    assert.equal(result.raw.projectKey, "SIKUTTAR");
    assert.equal(result.raw.issueKey, "SIKUTTAR-3");
    assert.equal(result.raw.title, "live webhook probe");
    assert.equal(result.raw.body, "from backlog");
    assert.equal(result.raw.notificationId, "99");
  }
});

test("ignoreNonIssueCreated", () => {
  const result = normalizeBacklogWebhook(
    {
      type: 2,
      project: { projectKey: "SIKUTTAR" },
      content: { key_id: 1, summary: "updated" },
    },
    { defaultSpaceKey: "npcdotcom" },
  );
  assert.equal(result.kind, "ignored");
});
