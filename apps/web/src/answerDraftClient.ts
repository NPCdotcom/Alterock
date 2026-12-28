import type { ReviewReason } from "./reviewReason.ts";

export type AnswerDraftSegment = {
  segmentId: string;
  kind: "fact" | "inference" | "missing";
  text: string;
  citationDocumentIds: string[];
};

export type AnswerDraftView = {
  draftId: string;
  inquiryId: string;
  tenantId: string;
  status: "draft" | "in_review" | "approved" | "rejected";
  title: string;
  segments: AnswerDraftSegment[];
  searchCriteriaLabelKeys: string[];
  createdBy: string;
  updatedBy: string;
  decidedBy?: string;
  decisionNote?: string;
  decisionReason?: ReviewReason;
  composerMode?: "mock" | "azure_openai";
  createdAt: string;
  updatedAt: string;
};

export type DraftHistoryRecord = {
  recordId: string;
  kind: "generated" | "replaced" | "decided" | "reopened";
  actor: string;
  recordedAt: string;
  draft: AnswerDraftView;
};

export type GenerateAnswerDraftResponse = {
  status: "generated" | "updated";
  created: boolean;
  draft: AnswerDraftView;
};

export type EditAnswerDraftResponse = {
  status: "edited";
  draft: AnswerDraftView;
};

export type SubmitAnswerDraftResponse = {
  status: "submitted" | "already_submitted";
  draft: AnswerDraftView;
};

export type DecideAnswerDraftReviewResponse = {
  status:
    | "approved"
    | "rejected"
    | "already_approved"
    | "already_rejected";
  draft: AnswerDraftView;
  knowledge?: { status: "promoted" | "failed"; message?: string };
};

type ClientError = { ok: false; status: number; message: string };

async function readJson(
  response: Response,
): Promise<Record<string, unknown> & { message?: string }> {
  return (await response.json()) as Record<string, unknown> & {
    message?: string;
  };
}

export function generateAnswerDraftPath(inquiryId: string): string {
  return `/api/inquiries/${encodeURIComponent(inquiryId)}/answer-drafts/generate`;
}

export function latestAnswerDraftPath(inquiryId: string): string {
  return `/api/inquiries/${encodeURIComponent(inquiryId)}/answer-drafts/latest`;
}

export function draftHistoryPath(inquiryId: string): string {
  return `/api/inquiries/${encodeURIComponent(inquiryId)}/answer-drafts/history`;
}

export function answerDraftPath(draftId: string): string {
  return `/api/answer-drafts/${encodeURIComponent(draftId)}`;
}

export function submitAnswerDraftPath(draftId: string): string {
  return `/api/answer-drafts/${encodeURIComponent(draftId)}/submit`;
}

export function reviewAnswerDraftPath(draftId: string): string {
  return `/api/answer-drafts/${encodeURIComponent(draftId)}/review`;
}

export async function postGenerateAnswerDraft(
  input: { inquiryId: string; actor: string; homeId?: string; limit?: number },
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; body: GenerateAnswerDraftResponse } | ClientError> {
  const response = await fetchImpl(generateAnswerDraftPath(input.inquiryId), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      actor: input.actor,
      homeId: input.homeId,
      limit: input.limit,
    }),
  });
  const body = await readJson(response);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: body.message ?? `POST generate failed (${response.status})`,
    };
  }
  return { ok: true, body: body as unknown as GenerateAnswerDraftResponse };
}

export async function fetchLatestAnswerDraft(
  inquiryId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; body: AnswerDraftView } | ClientError> {
  const response = await fetchImpl(latestAnswerDraftPath(inquiryId));
  const body = await readJson(response);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: body.message ?? `GET latest failed (${response.status})`,
    };
  }
  return { ok: true, body: body as unknown as AnswerDraftView };
}

export async function fetchDraftHistory(
  inquiryId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; body: { records: DraftHistoryRecord[] } } | ClientError> {
  const response = await fetchImpl(draftHistoryPath(inquiryId));
  const body = await readJson(response);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: body.message ?? `GET history failed (${response.status})`,
    };
  }
  return {
    ok: true,
    body: body as unknown as { records: DraftHistoryRecord[] },
  };
}

export async function patchEditAnswerDraft(
  input: {
    draftId: string;
    actor: string;
    title?: string;
    segments?: AnswerDraftSegment[];
    expectedUpdatedAt?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; body: EditAnswerDraftResponse } | ClientError> {
  const response = await fetchImpl(answerDraftPath(input.draftId), {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      actor: input.actor,
      title: input.title,
      segments: input.segments,
      expectedUpdatedAt: input.expectedUpdatedAt,
    }),
  });
  const body = await readJson(response);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: body.message ?? `PATCH edit failed (${response.status})`,
    };
  }
  return { ok: true, body: body as unknown as EditAnswerDraftResponse };
}

export async function postSubmitAnswerDraft(
  input: { draftId: string; actor: string },
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; body: SubmitAnswerDraftResponse } | ClientError> {
  const response = await fetchImpl(submitAnswerDraftPath(input.draftId), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ actor: input.actor }),
  });
  const body = await readJson(response);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: body.message ?? `POST submit failed (${response.status})`,
    };
  }
  return { ok: true, body: body as unknown as SubmitAnswerDraftResponse };
}

export async function postReviewAnswerDraft(
  input: {
    draftId: string;
    actor: string;
    decision: "approve" | "reject";
    note?: string;
    reason?: ReviewReason;
    expectedUpdatedAt?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; body: DecideAnswerDraftReviewResponse } | ClientError> {
  const response = await fetchImpl(reviewAnswerDraftPath(input.draftId), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      actor: input.actor,
      decision: input.decision,
      note: input.note,
      reason: input.reason,
      expectedUpdatedAt: input.expectedUpdatedAt,
    }),
  });
  const body = await readJson(response);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: body.message ?? `POST review failed (${response.status})`,
    };
  }
  return { ok: true, body: body as unknown as DecideAnswerDraftReviewResponse };
}
