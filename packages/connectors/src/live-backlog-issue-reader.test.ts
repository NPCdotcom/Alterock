import assert from "node:assert/strict";
import test from "node:test";
import { FetchConnectorError } from "@alterock/domain";
import { LiveBacklogIssueReader } from "./live-backlog-issue-reader.js";

test("live backlog reader maps summary/description", async () => {
  const reader = new LiveBacklogIssueReader({
    spaceKey: "npcdotcom",
    apiKey: "key-1",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          issueKey: "SIKUTTAR-3",
          summary: "実タイトル",
          description: "実本文",
          created: "2026-12-10T00:00:00Z",
          createdUser: { name: "alice" },
        }),
        { status: 200 },
      ),
  });

  const issue = await reader.fetchCanonicalIssue({
    tenantId: "debug",
    spaceKey: "npcdotcom",
    projectKey: "SIKUTTAR",
    issueKey: "SIKUTTAR-3",
  });

  assert.equal(issue.title, "実タイトル");
  assert.equal(issue.body, "実本文");
  assert.equal(issue.createdBy, "alice");
  assert.ok(!issue.title.startsWith("[mock]"));
});

test("live backlog reader maps 404 to source_not_found", async () => {
  const reader = new LiveBacklogIssueReader({
    spaceKey: "npcdotcom",
    apiKey: "key-1",
    fetchImpl: async () => new Response("{}", { status: 404 }),
  });

  await assert.rejects(
    () =>
      reader.fetchCanonicalIssue({
        tenantId: "debug",
        spaceKey: "npcdotcom",
        projectKey: "SIKUTTAR",
        issueKey: "SIKUTTAR-404",
      }),
    (error: unknown) =>
      error instanceof FetchConnectorError &&
      error.category === "source_not_found",
  );
});
