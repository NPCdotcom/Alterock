import {
  backlogAllowSeedFromEnv,
  ensureTenantProductCatalog,
  EnvSecretValueLoader,
  loadConnectorSecret,
  processFetchCanonicalIssue,
  type BacklogIssueReader,
  type FetchCanonicalIssueResult,
  type IntakeWorkerRepository,
} from "@alterock/domain";
import { createBacklogIssueReaderFromEnv } from "@alterock/connectors";
import {
  createCatalogRepository,
  createIntakeRepository,
  type IntakeStore,
} from "@alterock/persistence";

export type FetchCanonicalIssueQueueMessage = {
  jobId: string;
  workerId?: string;
};

export type FetchCanonicalIssueHandlerDeps = {
  repository: IntakeWorkerRepository;
  backlog: BacklogIssueReader;
  now?: string;
};

let defaultDeps: FetchCanonicalIssueHandlerDeps | null = null;
let bootstrapPromise: Promise<FetchCanonicalIssueHandlerDeps> | null = null;

export async function bootstrapFetchCanonicalIssueDeps(input?: {
  databaseUrl?: string;
}): Promise<FetchCanonicalIssueHandlerDeps> {
  const created = await createIntakeRepository({
    databaseUrl: input?.databaseUrl,
  });
  const catalogCreated = await createCatalogRepository({
    databaseUrl: input?.databaseUrl,
  });
  await ensureTenantProductCatalog({
    repository: catalogCreated.repository,
    backlogProjectAllows: backlogAllowSeedFromEnv(process.env),
  });
  const tenantId = process.env.TENANT_ID?.trim() || "alterbooth";
  const secret = await loadConnectorSecret({
    repository: catalogCreated.repository,
    tenantId,
    kind: "backlog_api_key",
    secrets: new EnvSecretValueLoader(process.env),
  });
  const apiKeyOverride =
    secret.kind === "loaded" && secret.value.trim()
      ? { apiKey: secret.value }
      : undefined;
  const backlog = createBacklogIssueReaderFromEnv(process.env, apiKeyOverride);
  console.log(
    `backlog issue reader mode=${backlog.mode} credential=${secret.kind} tenant=${tenantId}`,
  );
  if (
    backlog.mode === "mock" &&
    (process.env.BACKLOG_CONNECTOR_MODE ?? "").trim().toLowerCase() === "live"
  ) {
    console.error(
      "backlog reader unexpected mock under BACKLOG_CONNECTOR_MODE=live; check API key / credential ref",
    );
  }
  const deps: FetchCanonicalIssueHandlerDeps = {
    repository: created.repository as IntakeStore,
    backlog,
  };
  defaultDeps = deps;
  return deps;
}

export function setFetchCanonicalIssueDeps(
  deps: FetchCanonicalIssueHandlerDeps | null,
): void {
  defaultDeps = deps;
  bootstrapPromise = null;
}

export async function getFetchCanonicalIssueDeps(): Promise<FetchCanonicalIssueHandlerDeps> {
  const wantsLive =
    (process.env.BACKLOG_CONNECTOR_MODE ?? "").trim().toLowerCase() === "live";
  // Avoid sticky mock from an earlier cold start before API key was injected.
  const cachedMode = (
    defaultDeps?.backlog as { mode?: string } | undefined
  )?.mode;
  if (defaultDeps && wantsLive && cachedMode === "mock") {
    defaultDeps = null;
    bootstrapPromise = null;
  }
  if (defaultDeps) {
    return defaultDeps;
  }
  if (!bootstrapPromise) {
    bootstrapPromise = bootstrapFetchCanonicalIssueDeps();
  }
  return bootstrapPromise;
}

export async function handleFetchCanonicalIssueMessage(
  message: FetchCanonicalIssueQueueMessage,
  deps?: FetchCanonicalIssueHandlerDeps,
): Promise<FetchCanonicalIssueResult> {
  if (!message.jobId) {
    throw new Error("fetch-canonical-issue message requires jobId");
  }

  const resolvedDeps = deps ?? (await getFetchCanonicalIssueDeps());

  return processFetchCanonicalIssue({
    jobId: message.jobId,
    workerId:
      message.workerId ?? `worker:${process.env.WEBSITE_INSTANCE_ID ?? "local"}`,
    repository: resolvedDeps.repository,
    backlog: resolvedDeps.backlog,
    now: resolvedDeps.now,
  });
}
