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
  type TaxonomyRepository,
} from "@alterock/domain";

export type ConfirmLabelsHandlerDeps = {
  repository: IntakeWorkerRepository;
  taxonomy: Pick<TaxonomyRepository, "getActiveCatalog">;
  audits?: AuditRepository;
  now?: string;
};

async function toInquiryLabelsView(
  inquiry: InquiryRecord,
  taxonomy: ConfirmLabelsHandlerDeps["taxonomy"],
): Promise<InquiryLabelsView> {
  // Names are only for reading: a failed lookup must not report a saved change
  // as failed, so the key is shown instead.
  const canAdd = inquiry.labelConfirmationStatus === "proposed";
  const catalog =
    inquiry.labels.length === 0 && !canAdd
      ? null
      : await taxonomy
          .getActiveCatalog({
            tenantId: inquiry.tenantId,
            homeId: inquiry.productIds[0] ?? "_company",
          })
          .catch(() => null);
  const names = new Map(
    catalog?.labels.map((label) => [label.key, label.displayName]),
  );
  return InquiryLabelsViewSchema.parse({
    inquiryId: inquiry.inquiryId,
    tenantId: inquiry.tenantId,
    issueKey: inquiry.issueKey,
    title: inquiry.title,
    body: inquiry.body,
    classificationStatus: inquiry.classificationStatus,
    labelConfirmationStatus: inquiry.labelConfirmationStatus,
    state: inquiry.state,
    labels: inquiry.labels.map((label) => ({
      ...label,
      displayName: names.get(label.labelKey) || label.labelKey,
    })),
    ...(canAdd && {
      otherLabels: (catalog?.labels ?? [])
        .filter(
          ({ key, status }) =>
            status === "active" &&
            !inquiry.labels.some(({ labelKey }) => labelKey === key),
        )
        .map(({ labelId, key, displayName }) => ({
          labelId,
          labelKey: key,
          displayName: displayName || key,
        })),
    }),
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
    auditRepository: deps.audits,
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
      inquiry: await toInquiryLabelsView(result.inquiry, deps.taxonomy),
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
  return { status: 200, body: await toInquiryLabelsView(inquiry, deps.taxonomy) };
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
    taxonomy: deps.taxonomy,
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
  if (result.kind === "unknown_labels") {
    return {
      status: 409,
      body: {
        error: "labels_changed",
        category: "conflict",
        message: `labels are not in use for this product: ${result.labelKeys.join(", ")}`,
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
        inquiry: await toInquiryLabelsView(result.inquiry, deps.taxonomy),
      },
    };
  }

  return {
    status: 200,
    body: {
      status: "confirmed",
      revised: result.revised,
      inquiry: await toInquiryLabelsView(result.inquiry, deps.taxonomy),
    },
  };
}
