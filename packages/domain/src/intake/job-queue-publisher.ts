import { randomUUID } from "node:crypto";
import type {
  InquiryAcceptedQueueMessage,
  IntakeJobRecord,
  IntakeJobType,
  IntakeWorkerRepository,
  JobQueueMessage,
  JobQueueTransport,
  OutboxEventRecord,
  QueueTransportMessage,
} from "./types.js";
import {
  INQUIRY_ACCEPTED_QUEUE_NAME,
  INTAKE_JOB_QUEUE_NAMES,
} from "./types.js";

/** Azure Queue visibility timeout hard cap (7 days). */
export const MAX_VISIBILITY_TIMEOUT_SECONDS = 604_800;
export const DEFAULT_TRANSPORT_LEASE_MS = 30_000;

export function computeVisibilityTimeoutSeconds(input: {
  now: string;
  nextAttemptAt?: string;
  maxSeconds?: number;
}): number {
  if (!input.nextAttemptAt) {
    return 0;
  }
  const delayMs = Date.parse(input.nextAttemptAt) - Date.parse(input.now);
  if (!Number.isFinite(delayMs) || delayMs <= 0) {
    return 0;
  }
  const seconds = Math.ceil(delayMs / 1000);
  return Math.min(seconds, input.maxSeconds ?? MAX_VISIBILITY_TIMEOUT_SECONDS);
}

export function queueNameForJobType(jobType: IntakeJobType): string {
  return INTAKE_JOB_QUEUE_NAMES[jobType];
}

export type PublishPendingIntakeJobsResult = {
  attempted: number;
  published: number;
  skipped: number;
  failed: number;
  relayId: string;
};

export async function publishPendingIntakeJobs(input: {
  repository: IntakeWorkerRepository;
  transport: JobQueueTransport;
  now?: string;
  limit?: number;
  relayId?: string;
  leaseMs?: number;
}): Promise<PublishPendingIntakeJobsResult> {
  const now = input.now ?? new Date().toISOString();
  const relayId = input.relayId ?? `relay:${randomUUID()}`;
  const leaseMs = input.leaseMs ?? DEFAULT_TRANSPORT_LEASE_MS;
  const jobs = await input.repository.claimJobsForTransport({
    relayId,
    now,
    leaseMs,
    limit: input.limit ?? 50,
  });

  let published = 0;
  let skipped = 0;
  let failed = 0;

  for (const job of jobs) {
    const outcome = await publishOneJob({
      job,
      repository: input.repository,
      transport: input.transport,
      now,
      relayId,
    });
    if (outcome === "published") {
      published += 1;
    } else if (outcome === "skipped") {
      skipped += 1;
    } else {
      failed += 1;
    }
  }

  return {
    attempted: jobs.length,
    published,
    skipped,
    failed,
    relayId,
  };
}

async function publishOneJob(input: {
  job: IntakeJobRecord;
  repository: IntakeWorkerRepository;
  transport: JobQueueTransport;
  now: string;
  relayId: string;
}): Promise<"published" | "skipped" | "failed"> {
  const job = input.job;
  if (job.transportState === "delivered") {
    return "skipped";
  }
  if (job.state !== "queued" && job.state !== "retry_wait") {
    return "skipped";
  }

  const visibilityTimeoutSeconds = computeVisibilityTimeoutSeconds({
    now: input.now,
    nextAttemptAt: job.state === "retry_wait" ? job.nextAttemptAt : undefined,
  });

  const message: JobQueueMessage = {
    jobId: job.jobId,
    jobType: job.type,
    schemaVersion: "IntakeJobQueue.v1",
  };

  try {
    await input.transport.send({
      queueName: queueNameForJobType(job.type),
      message,
      visibilityTimeoutSeconds,
    });
  } catch {
    await input.repository.releaseJobTransportLease({
      jobId: job.jobId,
      version: job.version,
      relayId: input.relayId,
      now: input.now,
    });
    return "failed";
  }

  const marked = await input.repository.markJobTransportDelivered({
    jobId: job.jobId,
    version: job.version,
    now: input.now,
    relayId: input.relayId,
  });
  return marked ? "published" : "skipped";
}

export type PublishPendingInquiryAcceptedResult = {
  attempted: number;
  published: number;
  skipped: number;
  failed: number;
  relayId: string;
};

export async function publishPendingInquiryAcceptedEvents(input: {
  repository: IntakeWorkerRepository;
  transport: JobQueueTransport;
  now?: string;
  limit?: number;
  relayId?: string;
  leaseMs?: number;
}): Promise<PublishPendingInquiryAcceptedResult> {
  const now = input.now ?? new Date().toISOString();
  const relayId = input.relayId ?? `event-relay:${randomUUID()}`;
  const leaseMs = input.leaseMs ?? DEFAULT_TRANSPORT_LEASE_MS;
  const events = await input.repository.claimOutboxEventsForTransport({
    relayId,
    now,
    leaseMs,
    limit: input.limit ?? 50,
  });

  let published = 0;
  let skipped = 0;
  let failed = 0;

  for (const event of events) {
    const outcome = await publishOneOutboxEvent({
      event,
      repository: input.repository,
      transport: input.transport,
      now,
      relayId,
    });
    if (outcome === "published") {
      published += 1;
    } else if (outcome === "skipped") {
      skipped += 1;
    } else {
      failed += 1;
    }
  }

  return {
    attempted: events.length,
    published,
    skipped,
    failed,
    relayId,
  };
}

async function publishOneOutboxEvent(input: {
  event: OutboxEventRecord;
  repository: IntakeWorkerRepository;
  transport: JobQueueTransport;
  now: string;
  relayId: string;
}): Promise<"published" | "skipped" | "failed"> {
  const event = input.event;
  if (event.state === "delivered") {
    return "skipped";
  }

  const message: InquiryAcceptedQueueMessage = {
    outboxId: event.outboxId,
    eventType: "InquiryAccepted.v1",
    schemaVersion: "InquiryAcceptedQueue.v1",
    inquiryId: event.aggregateId,
  };

  try {
    await input.transport.send({
      queueName: INQUIRY_ACCEPTED_QUEUE_NAME,
      message,
      visibilityTimeoutSeconds: 0,
    });
  } catch {
    await input.repository.releaseOutboxEventLease({
      outboxId: event.outboxId,
      version: event.version,
      relayId: input.relayId,
      now: input.now,
    });
    return "failed";
  }

  const marked = await input.repository.markOutboxEventDelivered({
    outboxId: event.outboxId,
    version: event.version,
    now: input.now,
    relayId: input.relayId,
  });
  return marked ? "published" : "skipped";
}

export class InMemoryJobQueueTransport implements JobQueueTransport {
  readonly messages: Array<{
    queueName: string;
    message: QueueTransportMessage;
    visibilityTimeoutSeconds: number;
    sentAt: string;
  }> = [];
  failNextSend = false;

  async send(input: {
    queueName: string;
    message: QueueTransportMessage;
    visibilityTimeoutSeconds: number;
  }): Promise<void> {
    if (this.failNextSend) {
      this.failNextSend = false;
      throw new Error("simulated queue send failure");
    }
    this.messages.push({
      ...input,
      sentAt: new Date().toISOString(),
    });
  }
}
