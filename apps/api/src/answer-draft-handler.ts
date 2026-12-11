import {
  AnswerDraftViewSchema,
  DecideAnswerDraftReviewRequestSchema,
  DecideAnswerDraftReviewResponseSchema,
  EditAnswerDraftRequestSchema,
  EditAnswerDraftResponseSchema,
  GenerateAnswerDraftRequestSchema,
  GenerateAnswerDraftResponseSchema,
  SubmitAnswerDraftRequestSchema,
  SubmitAnswerDraftResponseSchema,
  type AnswerDraftView,
  type DecideAnswerDraftReviewResponse,
  type EditAnswerDraftResponse,
  type GenerateAnswerDraftResponse,
  type SubmitAnswerDraftResponse,
} from "@alterock/contracts";
import {
  decideAnswerDraftReview,
  editAnswerDraft,
  generateAnswerDraft,
  submitAnswerDraft,
  type AnswerDraftComposer,
  type AnswerDraftRecord,
  type AnswerDraftRepository,
  type AuditRepository,
  type IntakeWorkerRepository,
  type KnowledgeDocumentRepository,
  type KnowledgeGenerationRepository,
} from "@alterock/domain";

export type AnswerDraftHandlerDeps = {
  drafts: AnswerDraftRepository;
  inquiries: IntakeWorkerRepository;
  documents: KnowledgeDocumentRepository;
  generations: KnowledgeGenerationRepository;
  composer?: AnswerDraftComposer;
  audits?: AuditRepository;
  now?: string;
};

type ErrorBody = { error: string; category: string; message: string };

function toDraftView(draft: AnswerDraftRecord): AnswerDraftView {
  return AnswerDraftViewSchema.parse({
    draftId: draft.draftId,
    inquiryId: draft.inquiryId,
    tenantId: draft.tenantId,
    status: draft.status,
    title: draft.title,
    segments: draft.segments,
    searchCriteriaLabelKeys: draft.searchCriteriaLabelKeys,
    createdBy: draft.createdBy,
    updatedBy: draft.updatedBy,
    decidedBy: draft.decidedBy,
    decisionNote: draft.decisionNote,
    composerMode: draft.composerMode,
    promptVersion: draft.promptVersion,
    modelDeployment: draft.modelDeployment,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
  });
}

function invalidInput(message: string): { status: 400; body: ErrorBody } {
  return {
    status: 400,
    body: { error: "invalid_input", category: "invalid_input", message },
  };
}

function notFound(message: string): { status: 404; body: ErrorBody } {
  return {
    status: 404,
    body: { error: "not_found", category: "not_found", message },
  };
}

function conflict(
  error: string,
  message: string,
): { status: 409; body: ErrorBody } {
  return {
    status: 409,
    body: { error, category: "conflict", message },
  };
}

export async function handleGenerateAnswerDraft(
  inquiryId: string,
  rawBody: unknown,
  deps: AnswerDraftHandlerDeps,
): Promise<
  | { status: 200; body: GenerateAnswerDraftResponse }
  | { status: 400 | 404 | 409; body: ErrorBody }
> {
  if (!inquiryId?.trim()) {
    return invalidInput("inquiryId is required");
  }
  const parsed = GenerateAnswerDraftRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return invalidInput("actor is required");
  }

  const result = await generateAnswerDraft({
    inquiryId,
    actor: parsed.data.actor,
    homeId: parsed.data.homeId,
    limit: parsed.data.limit,
    generationRepository: deps.generations,
    inquiryRepository: deps.inquiries,
    documentRepository: deps.documents,
    draftRepository: deps.drafts,
    composer: deps.composer,
    now: deps.now,
  });

  if (result.kind === "not_found") {
    return notFound(`inquiry not found: ${result.inquiryId}`);
  }
  if (result.kind === "not_confirmed") {
    return conflict(
      "not_confirmed",
      `inquiry labels are not confirmed: ${result.inquiryId}`,
    );
  }
  if (result.kind === "rejected") {
    const conflictReasons = [
      "approved draft already exists",
      "draft is in_review",
    ];
    if (conflictReasons.some((part) => result.reason.includes(part))) {
      return conflict("conflict", result.reason);
    }
    return invalidInput(result.reason);
  }

  return {
    status: 200,
    body: GenerateAnswerDraftResponseSchema.parse({
      status: result.created ? "generated" : "updated",
      created: result.created,
      draft: toDraftView(result.draft),
    }),
  };
}

export async function handleGetLatestAnswerDraft(
  inquiryId: string,
  deps: AnswerDraftHandlerDeps,
): Promise<
  | { status: 200; body: AnswerDraftView }
  | { status: 400 | 404; body: ErrorBody }
> {
  if (!inquiryId?.trim()) {
    return invalidInput("inquiryId is required");
  }
  const draft = await deps.drafts.getLatestDraftForInquiry(inquiryId);
  if (!draft) {
    return notFound(`answer draft not found for inquiry: ${inquiryId}`);
  }
  return { status: 200, body: toDraftView(draft) };
}

export async function handleEditAnswerDraft(
  draftId: string,
  rawBody: unknown,
  deps: AnswerDraftHandlerDeps,
): Promise<
  | { status: 200; body: EditAnswerDraftResponse }
  | { status: 400 | 404 | 409; body: ErrorBody }
> {
  if (!draftId?.trim()) {
    return invalidInput("draftId is required");
  }
  const parsed = EditAnswerDraftRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return invalidInput("actor and title or segments are required");
  }

  const result = await editAnswerDraft({
    draftId,
    actor: parsed.data.actor,
    title: parsed.data.title,
    segments: parsed.data.segments,
    draftRepository: deps.drafts,
    now: deps.now,
  });

  if (result.kind === "not_found") {
    return notFound(`answer draft not found: ${result.draftId}`);
  }
  if (result.kind === "rejected") {
    if (result.reason.includes("not editable")) {
      return conflict("not_editable", result.reason);
    }
    return invalidInput(result.reason);
  }

  return {
    status: 200,
    body: EditAnswerDraftResponseSchema.parse({
      status: "edited",
      draft: toDraftView(result.draft),
    }),
  };
}

export async function handleSubmitAnswerDraft(
  draftId: string,
  rawBody: unknown,
  deps: AnswerDraftHandlerDeps,
): Promise<
  | { status: 200; body: SubmitAnswerDraftResponse }
  | { status: 400 | 404 | 409; body: ErrorBody }
> {
  if (!draftId?.trim()) {
    return invalidInput("draftId is required");
  }
  const parsed = SubmitAnswerDraftRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return invalidInput("actor is required");
  }

  const result = await submitAnswerDraft({
    draftId,
    actor: parsed.data.actor,
    draftRepository: deps.drafts,
    now: deps.now,
  });

  if (result.kind === "not_found") {
    return notFound(`answer draft not found: ${result.draftId}`);
  }
  if (result.kind === "rejected_input") {
    if (result.reason.includes("cannot submit") || result.reason.includes("approved")) {
      return conflict("conflict", result.reason);
    }
    return invalidInput(result.reason);
  }
  if (result.kind === "already_submitted") {
    return {
      status: 200,
      body: SubmitAnswerDraftResponseSchema.parse({
        status: "already_submitted",
        draft: toDraftView(result.draft),
      }),
    };
  }

  return {
    status: 200,
    body: SubmitAnswerDraftResponseSchema.parse({
      status: "submitted",
      draft: toDraftView(result.draft),
    }),
  };
}

export async function handleDecideAnswerDraftReview(
  draftId: string,
  rawBody: unknown,
  deps: AnswerDraftHandlerDeps,
): Promise<
  | { status: 200; body: DecideAnswerDraftReviewResponse }
  | { status: 400 | 404 | 409; body: ErrorBody }
> {
  if (!draftId?.trim()) {
    return invalidInput("draftId is required");
  }
  const parsed = DecideAnswerDraftReviewRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return invalidInput("actor and decision (approve|reject) are required");
  }

  const result = await decideAnswerDraftReview({
    draftId,
    actor: parsed.data.actor,
    decision: parsed.data.decision,
    note: parsed.data.note,
    draftRepository: deps.drafts,
    inquiryRepository: deps.inquiries,
    auditRepository: deps.audits,
    now: deps.now,
  });

  if (result.kind === "not_found") {
    return notFound(`answer draft not found: ${result.draftId}`);
  }
  if (result.kind === "rejected_input") {
    if (result.reason.includes("in_review")) {
      return conflict("not_in_review", result.reason);
    }
    return invalidInput(result.reason);
  }
  if (
    result.kind === "already_approved" ||
    result.kind === "already_rejected"
  ) {
    return {
      status: 200,
      body: DecideAnswerDraftReviewResponseSchema.parse({
        status: result.kind,
        draft: toDraftView(result.draft),
      }),
    };
  }

  return {
    status: 200,
    body: DecideAnswerDraftReviewResponseSchema.parse({
      status: result.kind,
      draft: toDraftView(result.draft),
    }),
  };
}
