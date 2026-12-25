import {
  CancelPoisonJobRequestSchema,
  CancelPoisonJobResponseSchema,
  ListOperationsInquiriesResponseSchema,
  RetryPoisonJobRequestSchema,
  RetryPoisonJobResponseSchema,
  type CancelPoisonJobResponse,
  type ListOperationsInquiriesResponse,
  type RetryPoisonJobResponse,
} from "@alterock/contracts";
import {
  cancelPoisonJob,
  listOperationsInquiries,
  resolveActor,
  retryPoisonJob,
  type AnswerDraftRepository,
  type AuditRepository,
  type IntakeWorkerRepository,
  type OperationsFocus,
  type OperationsInquiryRow,
  type OperationsJobView,
} from "@alterock/domain";

export type OperationsHandlerDeps = {
  inquiries: IntakeWorkerRepository;
  audits?: AuditRepository;
  drafts?: AnswerDraftRepository;
  backlogReplyMode?: "mock" | "live";
  defaultTenantId: string;
  defaultServiceActor?: string;
  now?: string;
};

type ErrorBody = { error: string; category: string; message: string };

function toJobView(job: OperationsJobView) {
  return {
    jobId: job.jobId,
    type: job.type,
    state: job.state,
    attempts: job.attempts,
    lastErrorCategory: job.lastErrorCategory,
    nextAttemptAt: job.nextAttemptAt,
  };
}

function toRowView(row: OperationsInquiryRow) {
  return {
    inquiryId: row.inquiryId,
    tenantId: row.tenantId,
    issueKey: row.issueKey,
    title: row.title,
    state: row.state,
    classificationStatus: row.classificationStatus,
    labelConfirmationStatus: row.labelConfirmationStatus,
    productIds: row.productIds,
    attention: row.attention,
    answer: row.answer,
    commentCount: row.commentCount,
    jobs: row.jobs.map(toJobView),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function handleListOperationsInquiries(
  deps: OperationsHandlerDeps,
  query?: { productId?: string; focus?: string; tenantId?: string },
): Promise<
  | { status: 200; body: ListOperationsInquiriesResponse }
  | { status: 400; body: ErrorBody }
> {
  const focusRaw = query?.focus ?? "all";
  if (focusRaw !== "all" && focusRaw !== "attention") {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: "focus must be all or attention",
      },
    };
  }
  const focus = focusRaw as OperationsFocus;
  const tenantId = query?.tenantId?.trim() || deps.defaultTenantId;
  const result = await listOperationsInquiries({
    tenantId,
    productId: query?.productId,
    focus,
    repository: deps.inquiries,
    draftRepository: deps.drafts,
  });
  if (result.kind === "rejected") {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: result.reason,
      },
    };
  }
  return {
    status: 200,
    body: ListOperationsInquiriesResponseSchema.parse({
      tenantId,
      productId: query?.productId,
      focus,
      rows: result.rows.map(toRowView),
      backlogReplyMode: deps.backlogReplyMode,
      serverTime: new Date().toISOString(),
    }),
  };
}

export async function handleRetryPoisonJob(
  jobId: string,
  rawBody: unknown,
  deps: OperationsHandlerDeps,
): Promise<
  | { status: 200; body: RetryPoisonJobResponse }
  | { status: 400 | 404 | 409; body: ErrorBody }
> {
  if (!jobId?.trim()) {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: "jobId is required",
      },
    };
  }
  const parsed = RetryPoisonJobRequestSchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: "invalid body",
      },
    };
  }

  const actor = resolveActor({
    explicitActor: parsed.data.actor,
    defaultServiceActor: deps.defaultServiceActor,
  });

  const result = await retryPoisonJob({
    jobId,
    actor,
    correlationId: parsed.data.correlationId,
    repository: deps.inquiries,
    auditRepository: deps.audits,
    now: deps.now,
  });

  if (result.kind === "not_found") {
    return {
      status: 404,
      body: {
        error: "not_found",
        category: "not_found",
        message: `job not found: ${result.jobId}`,
      },
    };
  }
  if (result.kind === "rejected") {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: result.reason,
      },
    };
  }
  if (result.kind === "not_poison") {
    return {
      status: 409,
      body: {
        error: "not_poison",
        category: "conflict",
        message: `job is not poison (state=${result.job.state})`,
      },
    };
  }

  return {
    status: 200,
    body: RetryPoisonJobResponseSchema.parse({
      status: "retried",
      job: toJobView({
        jobId: result.job.jobId,
        type: result.job.type,
        state: result.job.state,
        attempts: result.job.attempts,
        lastErrorCategory: result.job.lastErrorCategory,
        nextAttemptAt: result.job.nextAttemptAt,
      }),
    }),
  };
}

export async function handleCancelPoisonJob(
  jobId: string,
  rawBody: unknown,
  deps: OperationsHandlerDeps,
): Promise<
  | { status: 200; body: CancelPoisonJobResponse }
  | { status: 400 | 404 | 409; body: ErrorBody }
> {
  if (!jobId?.trim()) {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: "jobId is required",
      },
    };
  }
  const parsed = CancelPoisonJobRequestSchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: "invalid body",
      },
    };
  }

  const actor = resolveActor({
    explicitActor: parsed.data.actor,
    defaultServiceActor: deps.defaultServiceActor,
  });

  const result = await cancelPoisonJob({
    jobId,
    actor,
    correlationId: parsed.data.correlationId,
    repository: deps.inquiries,
    auditRepository: deps.audits,
    now: deps.now,
  });

  if (result.kind === "not_found") {
    return {
      status: 404,
      body: {
        error: "not_found",
        category: "not_found",
        message: `job not found: ${result.jobId}`,
      },
    };
  }
  if (result.kind === "rejected") {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: result.reason,
      },
    };
  }
  if (result.kind === "not_poison") {
    return {
      status: 409,
      body: {
        error: "not_poison",
        category: "conflict",
        message: `job is not poison (state=${result.job.state})`,
      },
    };
  }

  return {
    status: 200,
    body: CancelPoisonJobResponseSchema.parse({
      status: "cancelled",
      job: toJobView({
        jobId: result.job.jobId,
        type: result.job.type,
        state: result.job.state,
        attempts: result.job.attempts,
        lastErrorCategory: result.job.lastErrorCategory,
        nextAttemptAt: result.job.nextAttemptAt,
      }),
    }),
  };
}
