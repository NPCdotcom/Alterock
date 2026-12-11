import assert from "node:assert/strict";
import test from "node:test";
import { LiveGitHubIssueWriter } from "./live-github-issue-writer.js";

test("live github writer creates issue with marker", async () => {
  const calls: Array<{ url: string; body?: string }> = [];
  const writer = new LiveGitHubIssueWriter({
    token: "tok",
    fetchImpl: async (url, init) => {
      calls.push({
        url: String(url),
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      return new Response(
        JSON.stringify({
          number: 42,
          html_url: "https://github.com/NPCdotcom/Sikuttar/issues/42",
        }),
        { status: 201 },
      );
    },
  });

  const created = await writer.createIssue({
    repository: "NPCdotcom/Sikuttar",
    title: "from alterock",
    body: "hello",
    marker: "<!-- alterock:inquiry:abc -->",
  });

  assert.equal(created.number, 42);
  assert.ok(calls[0]?.body?.includes("<!-- alterock:inquiry:abc -->"));
});

test("live github writer findByMarker returns hit", async () => {
  const writer = new LiveGitHubIssueWriter({
    token: "tok",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          items: [
            {
              number: 7,
              html_url: "https://github.com/NPCdotcom/Sikuttar/issues/7",
              body: "x <!-- alterock:inquiry:abc --> y",
            },
          ],
        }),
        { status: 200 },
      ),
  });

  const found = await writer.findByMarker({
    repository: "NPCdotcom/Sikuttar",
    marker: "<!-- alterock:inquiry:abc -->",
  });
  assert.equal(found?.number, 7);
});
