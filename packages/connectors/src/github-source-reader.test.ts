import assert from "node:assert/strict";
import test from "node:test";
import { GitHubSourceReader } from "./github-source-reader.js";

test("lists and reads files at the fixed commit", async () => {
  const urls: string[] = [];
  const reader = new GitHubSourceReader({
    fetchImpl: (async (url: string) => {
      urls.push(url);
      return url.includes("/git/trees/")
        ? Response.json({
            tree: [
              { path: "src", type: "tree" },
              { path: "docs/要件.md", type: "blob", size: 3, sha: "a1" },
            ],
          })
        : new Response("text");
    }) as typeof fetch,
  });
  const at = { repository: "o/r", commit: "abc" };
  assert.deepEqual(await reader.listFiles(at), [{ path: "docs/要件.md", size: 3, sha: "a1" }]);
  const file = await reader.readFile({ ...at, path: "docs/要件.md" });
  assert.equal(file.text, "text");
  assert.match(urls[1]!, /contents\/docs\/%E8.*\.md\?ref=abc$/);
  assert.match(file.url, /^https:\/\/github\.com\/o\/r\/blob\/abc\/docs\//);
});

test("an incomplete list or a failed request is an error", async () => {
  const at = { repository: "o/r", commit: "abc" };
  for (const response of [
    () => Response.json({ truncated: true, tree: [] }),
    () => new Response("", { status: 404 }),
  ]) {
    const reader = new GitHubSourceReader({
      fetchImpl: (async () => response()) as typeof fetch,
    });
    await assert.rejects(reader.listFiles(at));
  }
});
