export type AnswerReflectionView = {
  reflectionId: string;
  naturalKey: string;
  draftId: string;
  inquiryId: string;
  tenantId: string;
  target: "backlog" | "github";
  status: "succeeded" | "failed";
  body: string;
  actor: string;
  externalCommentId?: string;
  lastError?: string;
  attemptCount: number;
  createdAt: string;
  updatedAt: string;
};

export type ReflectAnswerDraftResponse = {
  status: "reflected" | "already_reflected" | "failed";
  created?: boolean;
  reflection: AnswerReflectionView;
};

type ClientError = { ok: false; status: number; message: string };

async function readJson(
  response: Response,
): Promise<Record<string, unknown> & { message?: string }> {
  return (await response.json()) as Record<string, unknown> & {
    message?: string;
  };
}

export function reflectAnswerDraftPath(draftId: string): string {
  return `/api/answer-drafts/${encodeURIComponent(draftId)}/reflect`;
}

export function latestAnswerReflectionPath(draftId: string): string {
  return `/api/answer-drafts/${encodeURIComponent(draftId)}/reflection`;
}

export async function postReflectAnswerDraft(
  input: { draftId: string; actor: string },
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; body: ReflectAnswerDraftResponse } | ClientError> {
  const response = await fetchImpl(reflectAnswerDraftPath(input.draftId), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ actor: input.actor }),
  });
  const body = await readJson(response);
  if (!response.ok) {
    if (
      response.status === 502 &&
      body &&
      typeof body === "object" &&
      "reflection" in body
    ) {
      return {
        ok: true,
        body: body as unknown as ReflectAnswerDraftResponse,
      };
    }
    return {
      ok: false,
      status: response.status,
      message: body.message ?? `POST reflect failed (${response.status})`,
    };
  }
  return { ok: true, body: body as unknown as ReflectAnswerDraftResponse };
}

export async function fetchLatestAnswerReflection(
  draftId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; body: AnswerReflectionView } | ClientError> {
  const response = await fetchImpl(latestAnswerReflectionPath(draftId));
  const body = await readJson(response);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: body.message ?? `GET reflection failed (${response.status})`,
    };
  }
  return { ok: true, body: body as unknown as AnswerReflectionView };
}
