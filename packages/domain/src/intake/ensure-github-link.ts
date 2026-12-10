import { classifyFetchFailure } from "./classify-failure.js";
import type {
  ExternalLinkRecord,
  GitHubIssueWriter,
  IntakeWorkerRepository,
  InquiryRecord,
  WorkerFailureCategory,
} from "./types.js";
import { githubInquiryMarker } from "./types.js";

export class GitHubConnectorError extends Error {
  readonly category: WorkerFailureCategory;

  constructor(category: WorkerFailureCategory, message: string) {
    super(message);
    this.category = category;
  }
}

export type EnsureGitHubLinkResult =
  | {
      kind: "succeeded";
      link: ExternalLinkRecord;
      createdIssue: boolean;
    }
  | { kind: "lost_claim" }
  | {
      kind: "retry_wait" | "poison";
      category: WorkerFailureCategory;
      message: string;
      link?: ExternalLinkRecord;
    };

function buildIssueBody(inquiry: InquiryRecord, marker: string): string {
  return [
    marker,
    "",
    inquiry.body,
    "",
    `Source: ${inquiry.sourceUrl}`,
    `Backlog: ${inquiry.spaceKey}/${inquiry.projectKey}/${inquiry.issueKey}`,
  ].join("\n");
}

async function completeJob(
  repository: IntakeWorkerRepository,
  jobId: string,
  version: number,
  attempts: number,
  now: string,
  correlationId: string,
): Promise<boolean> {
  const completed = await repository.completeFetchJob({
    jobId,
    version,
    now,
    correlationId,
  });
  if (completed) {
    return true;
  }
  const classified = classifyFetchFailure({
    category: "conflict",
    attempts,
    now,
  });
  await repository.failFetchJob({
    jobId,
    version,
    now,
    correlationId,
    category: "conflict",
    nextState: classified.nextState,
    nextAttemptAt: classified.nextAttemptAt,
  });
  return false;
}

export async function processEnsureGitHubLink(input: {
  jobId: string;
  workerId: string;
  repository: IntakeWorkerRepository;
  github: GitHubIssueWriter;
  now?: string;
  leaseMs?: number;
}): Promise<EnsureGitHubLinkResult> {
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
  if (!job.inquiryId) {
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
      message: "ensure-github-link job missing inquiryId",
    };
  }

  const inquiry = await input.repository.getInquiry(job.inquiryId);
  if (!inquiry) {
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
      message: "inquiry missing",
    };
  }

  const marker = githubInquiryMarker(inquiry.inquiryId);
  const correlationId = inquiry.inquiryId;
  const repositoryName = inquiry.githubTarget.repository;

  try {
    let link = await input.repository.getExternalLinkByInquiry(inquiry.inquiryId);

    if (link?.state === "linked") {
      const ok = await completeJob(
        input.repository,
        job.jobId,
        job.version,
        job.attempts,
        now,
        correlationId,
      );
      if (!ok) {
        return {
          kind: "retry_wait",
          category: "conflict",
          message: "job completion lost to version conflict",
          link,
        };
      }
      return { kind: "succeeded", link, createdIssue: false };
    }

    // Always search marker before create when link is creating/reconciling/absent.
    const found = await input.github.findByMarker({
      repository: repositoryName,
      marker: link?.marker || marker,
    });

    if (found) {
      if (!link || link.state === "not_started" || link.state === "failed") {
        const prepared = await input.repository.prepareExternalLinkCreating({
          inquiry,
          marker,
          correlationId,
          now,
        });
        link = prepared.link;
      }
      const finalized = await input.repository.finalizeExternalLink({
        linkId: link!.linkId,
        version: link!.version,
        externalNumber: found.number,
        externalUrl: found.url,
        correlationId,
        now,
      });
      if (!finalized) {
        throw new GitHubConnectorError("conflict", "finalize lost version");
      }
      const ok = await completeJob(
        input.repository,
        job.jobId,
        job.version,
        job.attempts,
        now,
        correlationId,
      );
      if (!ok) {
        return {
          kind: "retry_wait",
          category: "conflict",
          message: "job completion lost to version conflict",
          link: finalized,
        };
      }
      return { kind: "succeeded", link: finalized, createdIssue: false };
    }

    // After unknown_outcome, never create again until marker appears.
    if (link?.state === "reconciliation_required") {
      const classified = classifyFetchFailure({
        category: "unknown_outcome",
        attempts: job.attempts,
        now,
      });
      await input.repository.failFetchJob({
        jobId: job.jobId,
        version: job.version,
        now,
        correlationId,
        category: "unknown_outcome",
        nextState: classified.nextState,
        nextAttemptAt: classified.nextAttemptAt,
      });
      return {
        kind: classified.nextState,
        category: "unknown_outcome",
        message: "marker not found; create suppressed while reconciling",
        link,
      };
    }

    const prepared = await input.repository.prepareExternalLinkCreating({
      inquiry,
      marker,
      correlationId,
      now,
    });
    if (prepared.outcome === "already_linked") {
      const ok = await completeJob(
        input.repository,
        job.jobId,
        job.version,
        job.attempts,
        now,
        correlationId,
      );
      if (!ok) {
        return {
          kind: "retry_wait",
          category: "conflict",
          message: "job completion lost to version conflict",
          link: prepared.link,
        };
      }
      return { kind: "succeeded", link: prepared.link, createdIssue: false };
    }

    link = prepared.link;

    const created = await input.github.createIssue({
      repository: repositoryName,
      title: inquiry.title,
      body: buildIssueBody(inquiry, marker),
      marker,
    });

    const finalized = await input.repository.finalizeExternalLink({
      linkId: link.linkId,
      version: link.version,
      externalNumber: created.number,
      externalUrl: created.url,
      correlationId,
      now,
    });
    if (!finalized) {
      throw new GitHubConnectorError("conflict", "finalize lost version");
    }

    const ok = await completeJob(
      input.repository,
      job.jobId,
      job.version,
      job.attempts,
      now,
      correlationId,
    );
    if (!ok) {
      return {
        kind: "retry_wait",
        category: "conflict",
        message: "job completion lost to version conflict",
        link: finalized,
      };
    }

    return { kind: "succeeded", link: finalized, createdIssue: true };
  } catch (error) {
    const category =
      error instanceof GitHubConnectorError ? error.category : "transient_dependency";

    if (category === "unknown_outcome") {
      const current = await input.repository.getExternalLinkByInquiry(inquiry.inquiryId);
      if (current) {
        await input.repository.markExternalLinkReconciliation({
          linkId: current.linkId,
          version: current.version,
          correlationId,
          now,
        });
      }
    }

    const classified = classifyFetchFailure({
      category,
      attempts: job.attempts,
      now,
    });
    await input.repository.failFetchJob({
      jobId: job.jobId,
      version: job.version,
      now,
      correlationId,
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
