import {
  AddReviewCommentRequestSchema,
  AnswerDraftViewSchema,
  DecideAnswerDraftReviewRequestSchema,
  DecideAnswerDraftReviewResponseSchema,
  EditAnswerDraftRequestSchema,
  EditAnswerDraftResponseSchema,
  GenerateAnswerDraftRequestSchema,
  GenerateAnswerDraftResponseSchema,
  IndexKnowledgeDocumentResponseSchema,
  ListDraftHistoryResponseSchema,
  ListReviewCommentsResponseSchema,
  ReopenAnswerDraftRequestSchema,
  ReopenAnswerDraftResponseSchema,
  ReviewCommentViewSchema,
  SubmitAnswerDraftRequestSchema,
  SubmitAnswerDraftResponseSchema,
  type AnswerDraftView,
  type DecideAnswerDraftReviewResponse,
  type EditAnswerDraftResponse,
  type GenerateAnswerDraftResponse,
  type IndexKnowledgeDocumentResponse,
  type ListDraftHistoryResponse,
  type ListReviewCommentsResponse,
  type ReopenAnswerDraftResponse,
  type ReviewCommentView,
  type SubmitAnswerDraftResponse,
} from "@alterock/contracts";
import {
  addReviewComment,
  decideAnswerDraftReview,
  editAnswerDraft,
  generateAnswerDraft,
  promoteApprovedAnswerToKnowledge,
  reopenAnswerDraftReview,
  submitAnswerDraft,
  type AnswerReflectionRepository,
  type AnswerDraftComposer,
  type AnswerDraftRecord,
  type AnswerDraftRepository,
  type AuditRepository,
  type IntakeWorkerRepository,
  type KnowledgeDocumentRecord,
  type KnowledgeDocumentRepository,
  type KnowledgeGenerationRepository,
  type SourceOf,
  type TaxonomyRepository,
} from "@alterock/domain";

export type AnswerDraftHandlerDeps = {
  drafts: AnswerDraftRepository;
  inquiries: IntakeWorkerRepository;
  documents: KnowledgeDocumentRepository;
  generations: KnowledgeGenerationRepository;
  taxonomy?: TaxonomyRepository;
  sourceOf?: SourceOf;
  composer?: AnswerDraftComposer;
  lessonsOf?: Parameters<typeof generateAnswerDraft>[0]["lessonsOf"];
  audits?: AuditRepository;
  now?: string;
};

function toDocumentView(document: KnowledgeDocumentRecord) {
  return {
    documentId: document.documentId,
    naturalKey: document.naturalKey,
    tenantId: document.tenantId,
    homeId: document.homeId,
    generationId: document.generationId,
    title: document.title,
    labelKeys: document.labelKeys,
    shareScope: document.shareScope,
    source: document.source,
  };
}

/** The approval is already saved, so a failure here is reported, not thrown. */
async function promoteAfterApproval(
  draftId: string,
  deps: AnswerDraftHandlerDeps,
): Promise<{ status: "promoted" | "failed"; message?: string }> {
  try {
    const promoted = await promoteApprovedAnswerToKnowledge({
      draftId,
      draftRepository: deps.drafts,
      inquiryRepository: deps.inquiries,
      documentRepository: deps.documents,
      generationRepository: deps.generations,
      taxonomyRepository: deps.taxonomy,
      now: deps.now,
    });
    if (promoted.kind === "promoted") {
      return { status: "promoted" };
    }
    return {
      status: "failed",
      message: promoted.kind === "rejected" ? promoted.reason : promoted.kind,
    };
  } catch (error) {
    console.error("promote approved answer failed", { draftId, error });
    return { status: "failed", message: "knowledge store unavailable" };
  }
}

/** Approving needs the approver role; sending back needs only agent. */
export function requiredRoleForReview(rawBody: unknown): "agent" | "approver" {
  const parsed = DecideAnswerDraftReviewRequestSchema.safeParse(rawBody);
  return parsed.success && parsed.data.decision === "approve"
    ? "approver"
    : "agent";
}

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
    decisionReason: draft.decisionReason,
    composerMode: draft.composerMode,
    lessonIds: draft.lessonIds,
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

function staleDraft(): { status: 409; body: ErrorBody } {
  return conflict(
    "draft_changed",
    "someone else changed this answer; reload before continuing",
  );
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
    taxonomyRepository: deps.taxonomy,
    sourceOf: deps.sourceOf,
    inquiryRepository: deps.inquiries,
    documentRepository: deps.documents,
    draftRepository: deps.drafts,
    composer: deps.composer,
    lessonsOf: deps.lessonsOf,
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
  if (result.kind === "stale") {
    return staleDraft();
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
    expectedUpdatedAt: parsed.data.expectedUpdatedAt,
    draftRepository: deps.drafts,
    now: deps.now,
  });

  if (result.kind === "not_found") {
    return notFound(`answer draft not found: ${result.draftId}`);
  }
  if (result.kind === "stale") {
    return staleDraft();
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
  if (result.kind === "stale") {
    return staleDraft();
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
    reason: parsed.data.reason,
    expectedUpdatedAt: parsed.data.expectedUpdatedAt,
    draftRepository: deps.drafts,
    inquiryRepository: deps.inquiries,
    auditRepository: deps.audits,
    now: deps.now,
  });

  if (result.kind === "not_found") {
    return notFound(`answer draft not found: ${result.draftId}`);
  }
  if (result.kind === "stale") {
    return staleDraft();
  }
  if (result.kind === "rejected_input") {
    if (result.reason.includes("in_review")) {
      return conflict("not_in_review", result.reason);
    }
    return invalidInput(result.reason);
  }
  if (result.kind === "already_rejected" || result.kind === "rejected") {
    return {
      status: 200,
      body: DecideAnswerDraftReviewResponseSchema.parse({
        status: result.kind,
        draft: toDraftView(result.draft),
      }),
    };
  }

  if (result.kind === "approved" || result.kind === "already_approved") {
    return {
      status: 200,
      body: DecideAnswerDraftReviewResponseSchema.parse({
        status: result.kind,
        draft: toDraftView(result.draft),
        knowledge: await promoteAfterApproval(result.draft.draftId, deps),
      }),
    };
  }

  return invalidInput("unsupported review result");
}

export async function handleReopenAnswerDraft(
  draftId: string,
  rawBody: unknown,
  deps: AnswerDraftHandlerDeps & { reflections: AnswerReflectionRepository },
): Promise<
  | { status: 200; body: ReopenAnswerDraftResponse }
  | { status: 400 | 403 | 404 | 409; body: ErrorBody }
> {
  const parsed = ReopenAnswerDraftRequestSchema.safeParse(rawBody);
  if (!draftId?.trim() || !parsed.success) {
    return invalidInput("draftId and actor are required");
  }
  const result = await reopenAnswerDraftReview({
    draftId,
    actor: parsed.data.actor,
    draftRepository: deps.drafts,
    inquiryRepository: deps.inquiries,
    reflectionRepository: deps.reflections,
    documentRepository: deps.documents,
    generationRepository: deps.generations,
    auditRepository: deps.audits,
    now: deps.now,
  });
  switch (result.kind) {
    case "not_found":
      return notFound(`answer draft not found: ${result.draftId}`);
    case "not_decider":
      return {
        status: 403,
        body: {
          error: "not_decider",
          category: "forbidden",
          message: "only the person who decided can undo the decision",
        },
      };
    case "already_reflected":
    case "stale": {
      // The approval still stands, so put its knowledge entry back.
      const draft = await deps.drafts.getDraft(draftId);
      if (draft?.status === "approved") {
        await promoteAfterApproval(draftId, deps);
      }
      return result.kind === "stale"
        ? staleDraft()
        : conflict(
            "already_reflected",
            "a reply was already started for this answer",
          );
    }
    case "rejected_input":
      return invalidInput(result.reason);
    default:
      return {
        status: 200,
        body: ReopenAnswerDraftResponseSchema.parse({
          status: result.kind,
          draft: toDraftView(result.draft),
        }),
      };
  }
}

export async function handleListReviewComments(
  inquiryId: string,
  deps: Pick<AnswerDraftHandlerDeps, "drafts">,
): Promise<
  | { status: 200; body: ListReviewCommentsResponse }
  | { status: 400; body: ErrorBody }
> {
  if (!inquiryId?.trim()) {
    return invalidInput("inquiryId is required");
  }
  return {
    status: 200,
    body: ListReviewCommentsResponseSchema.parse({
      inquiryId,
      comments: await deps.drafts.listReviewComments(inquiryId),
    }),
  };
}

/** What the AI wrote and what people decided, oldest first. */
export async function handleListDraftHistory(
  inquiryId: string,
  deps: Pick<AnswerDraftHandlerDeps, "drafts">,
): Promise<
  | { status: 200; body: ListDraftHistoryResponse }
  | { status: 400; body: ErrorBody }
> {
  if (!inquiryId?.trim()) {
    return invalidInput("inquiryId is required");
  }
  const records = await deps.drafts.listDraftHistory(inquiryId);
  return {
    status: 200,
    body: ListDraftHistoryResponseSchema.parse({
      inquiryId,
      records: records.map((record) => ({
        ...record,
        draft: toDraftView(record.draft),
      })),
    }),
  };
}

export async function handleAddReviewComment(
  draftId: string,
  rawBody: unknown,
  deps: Pick<AnswerDraftHandlerDeps, "drafts" | "now">,
): Promise<
  | { status: 200; body: ReviewCommentView }
  | { status: 400 | 404; body: ErrorBody }
> {
  const parsed = AddReviewCommentRequestSchema.safeParse(rawBody);
  if (!draftId?.trim() || !parsed.success) {
    return invalidInput("actor and a comment (max 4000 characters) are required");
  }
  const result = await addReviewComment({
    draftId,
    ...parsed.data,
    draftRepository: deps.drafts,
    now: deps.now,
  });
  if (result.kind === "not_found") {
    return notFound(`answer draft not found: ${result.draftId}`);
  }
  if (result.kind === "rejected") {
    return invalidInput(result.reason);
  }
  return { status: 200, body: ReviewCommentViewSchema.parse(result.comment) };
}

export async function handlePromoteApprovedAnswerToKnowledge(
  draftId: string,
  deps: AnswerDraftHandlerDeps,
): Promise<
  | { status: 200; body: IndexKnowledgeDocumentResponse }
  | { status: 400 | 404 | 409; body: ErrorBody }
> {
  if (!draftId?.trim()) {
    return invalidInput("draftId is required");
  }
  const promoted = await promoteApprovedAnswerToKnowledge({
    draftId,
    draftRepository: deps.drafts,
    inquiryRepository: deps.inquiries,
    documentRepository: deps.documents,
    generationRepository: deps.generations,
    taxonomyRepository: deps.taxonomy,
    now: deps.now,
  });
  if (promoted.kind === "not_found") {
    return notFound(`answer draft not found: ${promoted.draftId}`);
  }
  if (promoted.kind === "inquiry_not_found") {
    return notFound(`inquiry not found: ${promoted.inquiryId}`);
  }
  if (promoted.kind === "not_approved") {
    return conflict("not_approved", `draft is not approved: ${promoted.draftId}`);
  }
  if (promoted.kind === "rejected") {
    return invalidInput(promoted.reason);
  }
  return {
    status: 200,
    body: IndexKnowledgeDocumentResponseSchema.parse({
      status: promoted.outcome,
      document: toDocumentView(promoted.document),
    }),
  };
}
