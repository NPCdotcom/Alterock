import assert from "node:assert/strict";
import test from "node:test";
import {
  createBacklogIssueReaderFromEnv,
  createGitHubIssueWriterFromEnv,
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
