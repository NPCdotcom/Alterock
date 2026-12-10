import {
  processEnsureGitHubLink,
  type EnsureGitHubLinkResult,
  type GitHubIssueWriter,
  type IntakeWorkerRepository,
} from "@alterock/domain";
import { MockGitHubIssueWriter } from "@alterock/connectors";
import { getFetchCanonicalIssueDeps } from "./fetch-canonical-issue-handler.js";

export type EnsureGitHubLinkQueueMessage = {
  jobId: string;
  workerId?: string;
};

export type EnsureGitHubLinkHandlerDeps = {
  repository: IntakeWorkerRepository;
  github: GitHubIssueWriter;
  now?: string;
};

let defaultDeps: EnsureGitHubLinkHandlerDeps | null = null;

export function setEnsureGitHubLinkDeps(
  deps: EnsureGitHubLinkHandlerDeps | null,
): void {
  defaultDeps = deps;
}

export async function getEnsureGitHubLinkDeps(): Promise<EnsureGitHubLinkHandlerDeps> {
  if (defaultDeps) {
    return defaultDeps;
  }
  const shared = await getFetchCanonicalIssueDeps();
  defaultDeps = {
    repository: shared.repository,
    github: new MockGitHubIssueWriter(),
  };
  return defaultDeps;
}

export async function handleEnsureGitHubLinkMessage(
  message: EnsureGitHubLinkQueueMessage,
  deps?: EnsureGitHubLinkHandlerDeps,
): Promise<EnsureGitHubLinkResult> {
  if (!message.jobId) {
    throw new Error("ensure-github-link message requires jobId");
  }

  const resolvedDeps = deps ?? (await getEnsureGitHubLinkDeps());
  return processEnsureGitHubLink({
    jobId: message.jobId,
    workerId:
      message.workerId ?? `worker:${process.env.WEBSITE_INSTANCE_ID ?? "local"}`,
    repository: resolvedDeps.repository,
    github: resolvedDeps.github,
    now: resolvedDeps.now,
  });
}
