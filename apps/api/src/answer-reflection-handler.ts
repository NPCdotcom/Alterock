import {
  AnswerReflectionViewSchema,
  ReflectAnswerDraftRequestSchema,
  ReflectAnswerDraftResponseSchema,
  type AnswerReflectionView,
  type ReflectAnswerDraftResponse,
} from "@alterock/contracts";
import {
  reflectApprovedAnswer,
  type AnswerDraftRepository,
  type AnswerReflectionRecord,
  type AnswerReflectionRepository,
  type AuditRepository,
  type BacklogAnswerReflector,
  type IntakeWorkerRepository,
} from "@alterock/domain";

export type AnswerReflectionHandlerDeps = {
  drafts: AnswerDraftRepository;
  inquiries: IntakeWorkerRepository;
  reflections: AnswerReflectionRepository;
  backlog: BacklogAnswerReflector;
  audits?: AuditRepository;
  now?: string;
};

type ErrorBody = { error: string; category: string; message: string };

function toReflectionView(
  reflection: AnswerReflectionRecord,
): AnswerReflectionView {
  return AnswerReflectionViewSchema.parse({
    reflectionId: reflection.reflectionId,
    naturalKey: reflection.naturalKey,
    draftId: reflection.draftId,
    inquiryId: reflection.inquiryId,
    tenantId: reflection.tenantId,
    target: reflection.target,
    status: reflection.status,
    body: reflection.body,
    actor: reflection.actor,
    externalCommentId: reflection.externalCommentId,
    lastError: reflection.lastError,
    attemptCount: reflection.attemptCount,
    createdAt: reflection.createdAt,
    updatedAt: reflection.updatedAt,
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

export async function handleReflectAnswerDraft(
  draftId: string,
  rawBody: unknown,
  deps: AnswerReflectionHandlerDeps,
): Promise<
  | { status: 200; body: ReflectAnswerDraftResponse }
  | { status: 400 | 404 | 409 | 502; body: ErrorBody | ReflectAnswerDraftResponse }
> {
  if (!draftId?.trim()) {
    return invalidInput("draftId is required");
  }
  const parsed = ReflectAnswerDraftRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return invalidInput("actor is required");
  }

  const result = await reflectApprovedAnswer({
    draftId,
    actor: parsed.data.actor,
    draftRepository: deps.drafts,
    inquiryRepository: deps.inquiries,
    reflectionRepository: deps.reflections,
    backlog: deps.backlog,
    auditRepository: deps.audits,
    now: deps.now,
  });

  if (result.kind === "not_found") {
    return notFound(`answer draft not found: ${result.draftId}`);
  }
  if (result.kind === "inquiry_not_found") {
    return notFound(`inquiry not found: ${result.inquiryId}`);
  }
  if (result.kind === "not_approved") {
    return conflict(
      "not_approved",
      `draft is not approved: status=${result.status}`,
    );
  }
  if (result.kind === "rejected") {
    return invalidInput(result.reason);
  }
  if (result.kind === "failed") {
    return {
      status: 502,
      body: ReflectAnswerDraftResponseSchema.parse({
        status: "failed",
        reflection: toReflectionView(result.reflection),
      }),
    };
  }
  if (result.kind === "already_reflected") {
    return {
      status: 200,
      body: ReflectAnswerDraftResponseSchema.parse({
        status: "already_reflected",
        reflection: toReflectionView(result.reflection),
      }),
    };
  }

  return {
    status: 200,
    body: ReflectAnswerDraftResponseSchema.parse({
      status: "reflected",
      created: result.created,
      reflection: toReflectionView(result.reflection),
    }),
  };
}

export async function handleGetLatestAnswerReflection(
  draftId: string,
  deps: AnswerReflectionHandlerDeps,
): Promise<
  | { status: 200; body: AnswerReflectionView }
  | { status: 400 | 404; body: ErrorBody }
> {
  if (!draftId?.trim()) {
    return invalidInput("draftId is required");
  }
  const reflection = await deps.reflections.getLatestForDraft(draftId);
  if (!reflection) {
    return notFound(`answer reflection not found for draft: ${draftId}`);
  }
  return { status: 200, body: toReflectionView(reflection) };
}
