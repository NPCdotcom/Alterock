import {
  processFetchCanonicalIssue,
  type FetchCanonicalIssueResult,
  type IntakeWorkerRepository,
  type BacklogIssueReader,
} from "@alterock/domain";
import { MockBacklogIssueReader } from "@alterock/connectors";
import { createIntakeRepository, type IntakeStore } from "@alterock/persistence";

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
  const deps: FetchCanonicalIssueHandlerDeps = {
    repository: created.repository as IntakeStore,
    backlog: new MockBacklogIssueReader(),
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
