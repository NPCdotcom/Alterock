import type { AnswerDraftSegment, AnswerDraftView } from './answerDraftClient.ts'

export function draftIsEditable(
  status: AnswerDraftView['status'] | undefined,
): boolean {
  return status === 'draft' || status === 'rejected'
}

export function draftCanSubmit(
  status: AnswerDraftView['status'] | undefined,
): boolean {
  return status === 'draft' || status === 'rejected'
}

export function draftCanReview(
  status: AnswerDraftView['status'] | undefined,
): boolean {
  return status === 'in_review'
}

export function draftCanReflect(
  status: AnswerDraftView['status'] | undefined,
): boolean {
  return status === 'approved'
}

export function applySegmentTexts(
  segments: AnswerDraftSegment[],
  texts: string[],
): AnswerDraftSegment[] {
  return segments.map((segment, index) => ({
    ...segment,
    text: texts[index] ?? segment.text,
  }))
}

export function inquirySearchPath(inquiryId: string): string {
  return `/api/inquiries/${encodeURIComponent(inquiryId)}/knowledge/search`
}
