import type { AnswerDraftView } from './answerDraftClient.ts'
import type { ReviewReason } from './reviewReason.ts'

export type ReviewVerdict = 'good' | 'needs_fix'

export type ReviewCommentView = {
  commentId: string
  inquiryId: string
  draftId: string
  actor: string
  verdict?: ReviewVerdict
  reason?: ReviewReason
  body: string
  createdAt: string
}

type Result<T> =
  | { ok: true; body: T }
  | { ok: false; status: number; message: string }

export const reviewCommentsPath = (inquiryId: string) =>
  `/api/inquiries/${encodeURIComponent(inquiryId)}/review-comments`

export const addReviewCommentPath = (draftId: string) =>
  `/api/answer-drafts/${encodeURIComponent(draftId)}/comments`

export const reopenAnswerDraftPath = (draftId: string) =>
  `/api/answer-drafts/${encodeURIComponent(draftId)}/reopen`

export const reclassifyInquiryPath = (inquiryId: string) =>
  `/api/inquiries/${encodeURIComponent(inquiryId)}/reclassify`

async function requestJson<T>(
  path: string,
  fetchImpl: typeof fetch,
  body?: unknown,
): Promise<Result<T>> {
  const response = await fetchImpl(
    path,
    body === undefined
      ? undefined
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
  )
  const json = (await response.json().catch(() => ({}))) as T & {
    message?: string
  }
  return response.ok
    ? { ok: true, body: json }
    : {
        ok: false,
        status: response.status,
        message: json.message ?? `request failed (${response.status})`,
      }
}

export function fetchReviewComments(
  inquiryId: string,
  fetchImpl: typeof fetch = fetch,
) {
  return requestJson<{ comments: ReviewCommentView[] }>(
    reviewCommentsPath(inquiryId),
    fetchImpl,
  )
}

export function postReviewComment(
  input: {
    draftId: string
    commentId: string
    actor: string
    body: string
    verdict?: ReviewVerdict
    reason?: ReviewReason
  },
  fetchImpl: typeof fetch = fetch,
) {
  const { draftId, ...body } = input
  return requestJson<ReviewCommentView>(
    addReviewCommentPath(draftId),
    fetchImpl,
    body,
  )
}

export function postReopenAnswerDraft(
  input: { draftId: string; actor: string },
  fetchImpl: typeof fetch = fetch,
) {
  return requestJson<{ draft: AnswerDraftView }>(
    reopenAnswerDraftPath(input.draftId),
    fetchImpl,
    { actor: input.actor },
  )
}

export function postReclassifyInquiry(
  inquiryId: string,
  fetchImpl: typeof fetch = fetch,
) {
  return requestJson<unknown>(reclassifyInquiryPath(inquiryId), fetchImpl, {})
}
