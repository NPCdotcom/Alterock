import { GitHubSourceReader } from "./github-source-reader.js";
import type { BacklogIssueReader, GitHubIssueWriter } from "@alterock/domain";
import { MockBacklogIssueReader } from "./backlog-issue-reader.js";
import { MockGitHubIssueWriter } from "./github-issue-writer.js";
import { LiveBacklogIssueReader } from "./live-backlog-issue-reader.js";
import { LiveGitHubIssueWriter } from "./live-github-issue-writer.js";
import { LiveGitHubOrgLister } from "./live-github-org-lister.js";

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

export function resolveGitHubTokenFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  overrides?: { token?: string },
): string {
  return (
    overrides?.token?.trim() ||
    env.GITHUB_TOKEN?.trim() ||
    env["GITHUB-TOKEN"]?.trim() ||
    env.GH_TOKEN?.trim() ||
    env.GITHUB_PAT?.trim() ||
    ""
  );
}

/**
 * Reads product files with a token of its own. The one that creates issues is
 * never used instead, so reading cannot gain its rights. Public repositories
 * need no token.
 */
export function createProductSourceReaderFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl?: typeof fetch,
): GitHubSourceReader {
  return new GitHubSourceReader({
    token: env.GITHUB_READ_TOKEN?.trim() || undefined,
    fetchImpl,
  });
}

/** B-C: live org/user repo lister when a GitHub token is available. */
export function createGitHubOrgListerFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  overrides?: { token?: string },
): LiveGitHubOrgLister | null {
  const token = resolveGitHubTokenFromEnv(env, overrides);
  if (!token) {
    return null;
  }
  return new LiveGitHubOrgLister({ token });
}
