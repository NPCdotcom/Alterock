import type { BacklogIssueReader, GitHubIssueWriter } from "@alterock/domain";
import { MockBacklogIssueReader } from "./backlog-issue-reader.js";
import { MockGitHubIssueWriter } from "./github-issue-writer.js";
import { LiveBacklogIssueReader } from "./live-backlog-issue-reader.js";
import { LiveGitHubIssueWriter } from "./live-github-issue-writer.js";

export type ConnectorMode = "mock" | "live";

export function resolveConnectorMode(
  explicit: string | undefined,
  hasCredential: boolean,
): ConnectorMode {
  const mode = (explicit ?? "").trim().toLowerCase();
  if (mode === "mock") return "mock";
  if (mode === "live") return hasCredential ? "live" : "mock";
  // Auto: live when credential present.
  return hasCredential ? "live" : "mock";
}

export function createBacklogIssueReaderFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  overrides?: { apiKey?: string; spaceKey?: string },
): BacklogIssueReader & { mode: ConnectorMode } {
  const apiKey =
    overrides?.apiKey?.trim() ||
    env.BACKLOG_API_KEY?.trim() ||
    env["BACKLOG-API-KEY"]?.trim() ||
    "";
  const spaceKey =
    overrides?.spaceKey?.trim() ||
    env.BACKLOG_SPACE_KEY?.trim() ||
    "npcdotcom";
  const requested = (env.BACKLOG_CONNECTOR_MODE ?? "").trim().toLowerCase();
  const mode = resolveConnectorMode(env.BACKLOG_CONNECTOR_MODE, Boolean(apiKey));
  if (mode === "live") {
    return new LiveBacklogIssueReader({ spaceKey, apiKey });
  }
  if (requested === "live" && !apiKey) {
    console.error(
      "BACKLOG_CONNECTOR_MODE=live but no API key resolved; falling back to mock",
    );
  }
  return new MockBacklogIssueReader();
}

export function createGitHubIssueWriterFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  overrides?: { token?: string },
): GitHubIssueWriter & { mode: ConnectorMode } {
  const token =
    overrides?.token?.trim() ||
    env.GITHUB_TOKEN?.trim() ||
    env["GITHUB-TOKEN"]?.trim() ||
    env.GH_TOKEN?.trim() ||
    env.GITHUB_PAT?.trim() ||
    "";
  const mode = resolveConnectorMode(env.GITHUB_CONNECTOR_MODE, Boolean(token));
  if (mode === "live") {
    return new LiveGitHubIssueWriter({ token });
  }
  return new MockGitHubIssueWriter();
}
