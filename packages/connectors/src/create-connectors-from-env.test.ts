import assert from "node:assert/strict";
import test from "node:test";
import {
  createBacklogIssueReaderFromEnv,
  createGitHubIssueWriterFromEnv,
  createProductSourceReaderFromEnv,
  resolveConnectorMode,
} from "./create-connectors-from-env.js";

test("resolveConnectorMode auto uses credential", () => {
  assert.equal(resolveConnectorMode(undefined, true), "live");
  assert.equal(resolveConnectorMode(undefined, false), "mock");
  assert.equal(resolveConnectorMode("mock", true), "mock");
  assert.equal(resolveConnectorMode("live", false), "mock");
});

test("factory picks mock without credentials", () => {
  const backlog = createBacklogIssueReaderFromEnv({});
  const github = createGitHubIssueWriterFromEnv({});
  assert.equal(backlog.mode, "mock");
  assert.equal(github.mode, "mock");
});

test("factory picks live with credentials", () => {
  const backlog = createBacklogIssueReaderFromEnv({
    BACKLOG_API_KEY: "k",
    BACKLOG_SPACE_KEY: "npcdotcom",
  });
  const github = createGitHubIssueWriterFromEnv({
    GITHUB_TOKEN: "t",
  });
  assert.equal(backlog.mode, "live");
  assert.equal(github.mode, "live");
});

test("product files are never read with the token that creates issues", async () => {
  const sent: Array<string | null> = [];
  const read = (env: NodeJS.ProcessEnv, status = 200) =>
    createProductSourceReaderFromEnv(env, (async (_url: string, init: RequestInit) => {
      sent.push(new Headers(init.headers).get("authorization"));
      return new Response("abc", { status });
    }) as unknown as typeof fetch).latestCommit("o/r");

  const issues = { GITHUB_TOKEN: "issues", GH_TOKEN: "issues", GITHUB_PAT: "issues" };
  await read(issues);
  await read({ ...issues, GITHUB_READ_TOKEN: "read" });
  await assert.rejects(read(issues, 404), /GITHUB_READ_TOKEN/);
  assert.deepEqual(sent, [null, "Bearer read", null]);
});
