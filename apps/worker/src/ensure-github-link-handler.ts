import {
  backlogAllowSeedFromEnv,
  ensureTenantProductCatalog,
  EnvSecretValueLoader,
  loadConnectorSecret,
  processEnsureGitHubLink,
  type EnsureGitHubLinkResult,
  type GitHubIssueWriter,
  type IntakeWorkerRepository,
} from "@alterock/domain";
import { createGitHubIssueWriterFromEnv } from "@alterock/connectors";
import { createCatalogRepository } from "@alterock/persistence";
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
  const catalogCreated = await createCatalogRepository();
  await ensureTenantProductCatalog({
    repository: catalogCreated.repository,
    backlogProjectAllows: backlogAllowSeedFromEnv(process.env),
  });
  const tenantId = process.env.TENANT_ID?.trim() || "alterbooth";
  const secret = await loadConnectorSecret({
    repository: catalogCreated.repository,
    tenantId,
    kind: "github_pat",
    secrets: new EnvSecretValueLoader(process.env),
  });
  const tokenOverride =
    secret.kind === "loaded" && secret.value.trim()
      ? { token: secret.value }
      : undefined;
  const github = createGitHubIssueWriterFromEnv(process.env, tokenOverride);
  console.log(
    `github issue writer mode=${github.mode} credential=${secret.kind}`,
  );
  defaultDeps = {
    repository: shared.repository,
    github,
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
