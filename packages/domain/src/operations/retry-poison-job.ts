import { emitAudit } from "../audit/emit-audit.js";
import type { AuditRepository } from "../audit/types.js";
import type { IntakeJobRecord, IntakeWorkerRepository } from "../intake/types.js";

export type RetryPoisonJobResult =
  | { kind: "retried"; job: IntakeJobRecord }
  | { kind: "not_poison"; job: IntakeJobRecord }
  | { kind: "not_found"; jobId: string }
  | { kind: "rejected"; reason: string };

export async function retryPoisonJob(input: {
  jobId: string;
  actor: string;
  repository: IntakeWorkerRepository;
  auditRepository?: AuditRepository;
  correlationId?: string;
  now?: string;
}): Promise<RetryPoisonJobResult> {
  if (!input.jobId?.trim()) {
    return { kind: "rejected", reason: "jobId is required" };
  }
  if (!input.actor?.trim()) {
    return { kind: "rejected", reason: "actor is required" };
  }

  const now = input.now ?? new Date().toISOString();
  const correlationId =
    input.correlationId?.trim() || `ops-retry:${input.jobId.trim()}`;
  const result = await input.repository.retryPoisonJob({
    jobId: input.jobId.trim(),
    actor: input.actor.trim(),
    correlationId,
    now,
  });

  if (result.outcome === "not_found") {
    return { kind: "not_found", jobId: input.jobId.trim() };
  }
  if (result.outcome === "not_poison") {
    return { kind: "not_poison", job: result.job };
  }

  const inquiryId = result.job.inquiryId;
  if (inquiryId) {
    const inquiry = await input.repository.getInquiry(inquiryId);
    await emitAudit({
      auditRepository: input.auditRepository,
      tenantId: inquiry?.tenantId ?? "unknown",
      inquiryId,
      correlationId,
      category: "retry",
      action: "job.poison_retried",
      actor: input.actor.trim(),
      objectType: "IntakeJob",
      objectId: result.job.jobId,
      productIds: inquiry?.productIds,
      fromState: "poison",
      toState: "queued",
      detail: {
        jobType: result.job.type,
        attempts: result.job.attempts,
      },
      now,
    });
  }

  return { kind: "retried", job: result.job };
}
