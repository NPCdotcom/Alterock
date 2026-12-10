import {
  createAzureJobQueueTransportFromEnv,
  type AzureQueueEnv,
} from "@alterock/connectors";
import {
  InMemoryJobQueueTransport,
  publishPendingInquiryAcceptedEvents,
  publishPendingIntakeJobs,
  type JobQueueTransport,
  type PublishPendingInquiryAcceptedResult,
  type PublishPendingIntakeJobsResult,
} from "@alterock/domain";
import { getFetchCanonicalIssueDeps } from "./fetch-canonical-issue-handler.js";

let transport: JobQueueTransport = new InMemoryJobQueueTransport();
let transportResolved = false;
let transportMode: "memory" | "azure" | "injected" = "memory";

export function setJobQueueTransport(next: JobQueueTransport): void {
  transport = next;
  transportResolved = true;
  transportMode = "injected";
}

export function getJobQueueTransport(): JobQueueTransport {
  return transport;
}

export function getJobQueueTransportMode(): "memory" | "azure" | "injected" {
  return transportMode;
}

/** Reset for tests. */
export function resetJobQueueTransportForTests(): void {
  transport = new InMemoryJobQueueTransport();
  transportResolved = false;
  transportMode = "memory";
}

export function resolveJobQueueTransport(
  env: AzureQueueEnv = process.env,
): JobQueueTransport {
  if (transportResolved && transportMode === "injected") {
    return transport;
  }

  const azure = createAzureJobQueueTransportFromEnv(env);
  if (azure) {
    transport = azure;
    transportMode = "azure";
  } else {
    transport = new InMemoryJobQueueTransport();
    transportMode = "memory";
  }
  transportResolved = true;
  return transport;
}

export type OutboxRelayResult = {
  jobs: PublishPendingIntakeJobsResult;
  events: PublishPendingInquiryAcceptedResult;
};

export async function runOutboxRelay(input?: {
  now?: string;
  limit?: number;
  env?: AzureQueueEnv;
}): Promise<OutboxRelayResult> {
  const deps = await getFetchCanonicalIssueDeps();
  const active = resolveJobQueueTransport(input?.env ?? process.env);
  const jobs = await publishPendingIntakeJobs({
    repository: deps.repository,
    transport: active,
    now: input?.now,
    limit: input?.limit,
  });
  const events = await publishPendingInquiryAcceptedEvents({
    repository: deps.repository,
    transport: active,
    now: input?.now,
    limit: input?.limit,
  });
  return { jobs, events };
}
