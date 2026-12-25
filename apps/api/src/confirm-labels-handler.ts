import {
  ConfirmLabelsRequestSchema,
  InquiryLabelsViewSchema,
  type ConfirmLabelsResponse,
  type InquiryLabelsView,
} from "@alterock/contracts";
import {
  confirmInquiryLabels,
  reclassifyInquiry,
  type AnswerDraftRepository,
  type AuditRepository,
  type InquiryRecord,
  type IntakeWorkerRepository,
  type LabelAssigner,
} from "@alterock/domain";

export type ConfirmLabelsHandlerDeps = {
  repository: IntakeWorkerRepository;
  audits?: AuditRepository;
  now?: string;
};

export function toInquiryLabelsView(inquiry: InquiryRecord): InquiryLabelsView {
  return InquiryLabelsViewSchema.parse({
    inquiryId: inquiry.inquiryId,
    tenantId: inquiry.tenantId,
    issueKey: inquiry.issueKey,
    title: inquiry.title,
    body: inquiry.body,
    classificationStatus: inquiry.classificationStatus,
    labelConfirmationStatus: inquiry.labelConfirmationStatus,
    state: inquiry.state,
    labels: inquiry.labels,
  });
}

export async function handleReclassifyInquiry(
  inquiryId: string,
  deps: ConfirmLabelsHandlerDeps & {
    assigner: LabelAssigner;
    drafts: AnswerDraftRepository;
  },
): Promise<
  | {
      status: 200;
      body: {
        status: "reclassified";
        previousState: InquiryRecord["state"];
        inquiry: InquiryLabelsView;
      };
    }
  | {
      status: 400 | 404 | 409;
      body: { error: string; category: string; message: string };
    }
> {
  if (!inquiryId?.trim()) {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: "inquiryId is required",
      },
    };
  }
  const result = await reclassifyInquiry({
    inquiryId,
    repository: deps.repository,
    draftRepository: deps.drafts,
    assigner: deps.assigner,
    now: deps.now,
  });
  if (result.kind === "not_found") {
    return {
      status: 404,
      body: {
        error: "not_found",
        category: "not_found",
        message: `inquiry not found: ${result.inquiryId}`,
      },
    };
  }
  if (result.kind === "blocked") {
    return {
      status: 409,
      body: {
        error: "draft_locked",
        category: "conflict",
        message: `labels cannot change while the answer draft is ${result.draftStatus}`,
      },
    };
  }
  if (result.kind === "conflict") {
    return {
      status: 409,
      body: {
        error: "inquiry_changed",
        category: "conflict",
        message: "inquiry changed during reclassification; reload and retry",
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
  return {
    status: 200,
    body: {
      status: "reclassified",
      previousState: result.previousState,
      inquiry: toInquiryLabelsView(result.inquiry),
    },
  };
}

export async function handleGetInquiryLabels(
  inquiryId: string,
  deps: ConfirmLabelsHandlerDeps,
): Promise<
  | { status: 200; body: InquiryLabelsView }
  | { status: 404; body: { error: string; category: string; message: string } }
> {
  const inquiry = await deps.repository.getInquiry(inquiryId);
  if (!inquiry) {
    return {
      status: 404,
      body: {
        error: "not_found",
        category: "not_found",
        message: `inquiry not found: ${inquiryId}`,
      },
    };
  }
  return { status: 200, body: toInquiryLabelsView(inquiry) };
}

export async function handleConfirmInquiryLabels(
  inquiryId: string,
  rawBody: unknown,
  deps: ConfirmLabelsHandlerDeps,
): Promise<
  | { status: 200; body: ConfirmLabelsResponse }
  | {
      status: 400 | 404 | 409;
      body: { error: string; category: string; message: string };
    }
> {
  const parsed = ConfirmLabelsRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: "actor is required; labels must be valid assignments when present",
      },
    };
  }

  const result = await confirmInquiryLabels({
    inquiryId,
    actor: parsed.data.actor,
    labels: parsed.data.labels,
    correlationId: parsed.data.correlationId,
    repository: deps.repository,
    auditRepository: deps.audits,
    now: deps.now,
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
  if (result.kind === "not_found") {
    return {
      status: 404,
      body: {
        error: "not_found",
        category: "not_found",
        message: `inquiry not found: ${result.inquiryId}`,
      },
    };
  }
  if (result.kind === "not_proposed") {
    return {
      status: 409,
      body: {
        error: "not_proposed",
        category: "conflict",
        message: `inquiry labels are not proposed: ${result.inquiry.labelConfirmationStatus}`,
      },
    };
  }
  if (result.kind === "already_confirmed") {
    return {
      status: 200,
      body: {
        status: "already_confirmed",
        inquiry: toInquiryLabelsView(result.inquiry),
      },
    };
  }

  return {
    status: 200,
    body: {
      status: "confirmed",
      revised: result.revised,
      inquiry: toInquiryLabelsView(result.inquiry),
    },
  };
}
