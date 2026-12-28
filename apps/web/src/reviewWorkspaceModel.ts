import type { AnswerDraftSegment, AnswerDraftView } from './answerDraftClient.ts'
import type { MessageKey } from './i18n.ts'
import type { InquiryEntry } from './inquiryStore.ts'
import type { KnowledgeSearchHit } from './knowledgeSearchClient.ts'
import type { OperationsInquiryRow } from './operationsDashboardClient.ts'
import type { Locale } from './uiPreferences.ts'

type DraftStatus = AnswerDraftView['status'] | undefined

/** What the list and the top filters show. "prep" is everything before review. */
export type ReviewStage = 'prep' | 'wait' | 'ok' | 'ng'
export type StageFilter = 'all' | ReviewStage

export const STAGES: ReviewStage[] = ['prep', 'wait', 'ok', 'ng']

export const STAGE_LABEL: Record<ReviewStage, MessageKey> = {
  prep: 'stagePrep',
  wait: 'stageWait',
  ok: 'stageOk',
  ng: 'stageNg',
}

export function stageOfStatus(status: DraftStatus): ReviewStage {
  switch (status) {
    case 'in_review':
      return 'wait'
    case 'approved':
      return 'ok'
    case 'rejected':
      return 'ng'
    default:
      return 'prep'
  }
}

export function countStages(
  rows: OperationsInquiryRow[],
): Record<StageFilter, number> {
  const counts = { all: rows.length, prep: 0, wait: 0, ok: 0, ng: 0 }
  for (const row of rows) {
    counts[stageOfStatus(row.answer?.status)] += 1
  }
  return counts
}

export function filterRows(
  rows: OperationsInquiryRow[],
  filter: StageFilter,
): OperationsInquiryRow[] {
  return filter === 'all'
    ? rows
    : rows.filter((row) => stageOfStatus(row.answer?.status) === filter)
}

export type PrepStep =
  | 'prepFailed'
  | 'prepClassifying'
  | 'prepLabels'
  | 'prepNoAnswer'
  | 'prepDraft'

/** The next thing a person has to do before the answer can be reviewed. */
export function prepStepOf(
  row: Pick<
    OperationsInquiryRow,
    'classificationStatus' | 'labelConfirmationStatus' | 'answer'
  >,
): PrepStep {
  if (row.answer) return 'prepDraft'
  if (row.labelConfirmationStatus === 'confirmed') return 'prepNoAnswer'
  if (row.classificationStatus === 'failed') return 'prepFailed'
  if (row.classificationStatus === 'pending') return 'prepClassifying'
  return 'prepLabels'
}

/** Approved answers are frozen; everything else can still be corrected. */
export function draftIsEditable(status: DraftStatus): boolean {
  return status !== undefined && status !== 'approved'
}

export function draftCanSubmit(status: DraftStatus): boolean {
  return status === 'draft' || status === 'rejected'
}

export function draftCanReview(status: DraftStatus): boolean {
  return status === 'in_review'
}

export function draftCanReflect(status: DraftStatus): boolean {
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

/** True when the list shows something the open inquiry has not read yet. */
export function rowIsAhead(
  row: OperationsInquiryRow,
  known: InquiryEntry,
): boolean {
  const { inquiry, draft, comments } = known
  // Undefined parts are already being read.
  return (
    (draft !== undefined &&
      (row.answer?.updatedAt ?? '') > (draft?.updatedAt ?? '')) ||
    (comments !== undefined && (row.commentCount ?? 0) > comments.length) ||
    (inquiry !== undefined &&
      (row.labelConfirmationStatus !== inquiry.labelConfirmationStatus ||
        row.classificationStatus !== inquiry.classificationStatus))
  )
}

/** Answers that changed since the last look and were not changed in this tab. */
export function answersChangedElsewhere(
  before: OperationsInquiryRow[],
  after: OperationsInquiryRow[],
  knownUpdatedAt: (inquiryId: string) => string | undefined,
): string[] {
  const previous = new Map(before.map((row) => [row.inquiryId, row]))
  return after.flatMap((row) => {
    const updatedAt = row.answer?.updatedAt
    const old = previous.get(row.inquiryId)
    return updatedAt &&
      old &&
      updatedAt > (old.answer?.updatedAt ?? '') &&
      updatedAt > (knownUpdatedAt(row.inquiryId) ?? '')
      ? [updatedAt]
      : []
  })
}

/** Evidence numbers in the order the answer cites them. */
export function numberCitations(
  segments: AnswerDraftSegment[],
): Map<string, number> {
  const numbers = new Map<string, number>()
  for (const segment of segments) {
    for (const documentId of segment.citationDocumentIds) {
      if (!numbers.has(documentId)) {
        numbers.set(documentId, numbers.size + 1)
      }
    }
  }
  return numbers
}

/** Approved answers are stored as "backlog" sources; the rest are documents. */
export function splitEvidence(
  hits: KnowledgeSearchHit[],
  numbers: Map<string, number>,
) {
  const rank = (hit: KnowledgeSearchHit) =>
    numbers.get(hit.documentId) ?? Number.MAX_SAFE_INTEGER
  const sorted = [...hits].sort((a, b) => rank(a) - rank(b))
  const isPast = (hit: KnowledgeSearchHit) =>
    hit.citation.source.type === 'backlog'
  const found = new Set(hits.map((hit) => hit.documentId))
  return {
    // Registered pages are candidates for every inquiry, so only cited ones show.
    documents: sorted.filter(
      (hit) =>
        !isPast(hit) &&
        (hit.matchedLabels.length > 0 || numbers.has(hit.documentId)),
    ),
    past: sorted.filter(isPast),
    /** Cited when the answer was written, but no longer found by search. */
    missingNumbers: [...numbers]
      .filter(([documentId]) => !found.has(documentId))
      .map(([, number]) => number),
  }
}

/** Only web links; a stored "javascript:" address must never become a link. */
export function safeHttpUrl(url: string | undefined): string | undefined {
  return url && /^https?:\/\//i.test(url) ? url : undefined
}

export function actorName(actor: string): string {
  return actor.replace(/^(user|service):/, '')
}

export function actorInitial(actor: string): string {
  return ([...actorName(actor)][0] ?? '?').toUpperCase()
}

/** Time today, month/day this year, otherwise the full date. */
export function formatWhen(
  iso: string,
  locale: Locale,
  now: Date = new Date(),
): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  const tag = locale === 'ja' ? 'ja-JP' : 'en-US'
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString(tag, { hour: '2-digit', minute: '2-digit' })
  }
  return date.toLocaleDateString(
    tag,
    date.getFullYear() === now.getFullYear()
      ? { month: 'numeric', day: 'numeric' }
      : { year: 'numeric', month: 'numeric', day: 'numeric' },
  )
}

const INQUIRY_HASH = '#/inquiries/'

export function inquiryHash(inquiryId: string): string {
  return INQUIRY_HASH + encodeURIComponent(inquiryId)
}

export function inquiryIdFromHash(hash: string): string | null {
  if (!hash.startsWith(INQUIRY_HASH)) {
    return null
  }
  try {
    return decodeURIComponent(hash.slice(INQUIRY_HASH.length)) || null
  } catch {
    return null
  }
}
