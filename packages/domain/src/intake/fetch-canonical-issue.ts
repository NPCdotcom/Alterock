import { classifyFetchFailure } from "./classify-failure.js";
import type {
  BacklogIssueReader,
  IntakeWorkerRepository,
  InquiryAcceptedV1,
  InquiryRecord,
  WorkerFailureCategory,
} from "./types.js";

export class FetchConnectorError extends Error {
  readonly category: WorkerFailureCategory;

  constructor(category: WorkerFailureCategory, message: string) {
    super(message);
    this.category = category;
  }
}

export type FetchCanonicalIssueResult =
  | {
      kind: "succeeded";
      inquiry: InquiryRecord;
      outboxPayload: InquiryAcceptedV1;
      created: boolean;
    }
  | {
      kind: "lost_claim";
    }
  | {
      kind: "retry_wait" | "poison";
      category: WorkerFailureCategory;
      message: string;
    };

export async function processFetchCanonicalIssue(input: {
  jobId: string;
  workerId: string;
  repository: IntakeWorkerRepository;
  backlog: BacklogIssueReader;
  now?: string;
  leaseMs?: number;
}): Promise<FetchCanonicalIssueResult> {
  const now = input.now ?? new Date().toISOString();
  const claim = await input.repository.claimJob({
    jobId: input.jobId,
    workerId: input.workerId,
    now,
    leaseMs: input.leaseMs ?? 30_000,
  });

  if (claim.outcome === "lost" || !claim.job) {
    return { kind: "lost_claim" };
  }

  const job = claim.job;
  const sourceEvent = await input.repository.getSourceEvent(job.sourceEventKey);
  if (!sourceEvent) {
    await input.repository.failFetchJob({
      jobId: job.jobId,
      version: job.version,
      now,
      correlationId: job.sourceEventKey,
      category: "permanent_dependency",
      nextState: "poison",
    });
    return {
      kind: "poison",
      category: "permanent_dependency",
      message: "source event missing",
    };
  }

  try {
    const canonical = await input.backlog.fetchCanonicalIssue({
      tenantId: sourceEvent.tenantId,
      spaceKey: sourceEvent.spaceKey,
      projectKey: sourceEvent.projectKey,
      issueKey: sourceEvent.issueKey,
    });

    const resolved = await input.repository.resolveInquiryAtomic({
      sourceEvent,
      canonical,
      correlationId: sourceEvent.correlationId,
      now,
    });

    const completed = await input.repository.completeFetchJob({
      jobId: job.jobId,
      version: job.version,
      now,
      correlationId: sourceEvent.correlationId,
    });
    if (!completed) {
      const classified = classifyFetchFailure({
        category: "conflict",
        attempts: job.attempts,
        now,
      });
      await input.repository.failFetchJob({
        jobId: job.jobId,
        version: job.version,
        now,
        correlationId: sourceEvent.correlationId,
        category: "conflict",
        nextState: classified.nextState,
        nextAttemptAt: classified.nextAttemptAt,
      });
      return {
        kind: classified.nextState,
        category: "conflict",
        message: "job completion lost to version conflict",
      };
    }

    return {
      kind: "succeeded",
      inquiry: resolved.inquiry,
      outboxPayload: resolved.outbox.payload,
      created: resolved.outcome === "created",
    };
  } catch (error) {
    const category =
      error instanceof FetchConnectorError ? error.category : "transient_dependency";
    const classified = classifyFetchFailure({
      category,
      attempts: job.attempts,
      now,
    });
    await input.repository.failFetchJob({
      jobId: job.jobId,
      version: job.version,
      now,
      correlationId: sourceEvent.correlationId,
      category,
      nextState: classified.nextState,
      nextAttemptAt: classified.nextAttemptAt,
    });
    return {
      kind: classified.nextState,
      category,
      message: error instanceof Error ? error.message : "unknown error",
    };
  }
}
