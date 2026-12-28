import {
  fetchLatestAnswerDraft,
  postGenerateAnswerDraft,
} from './answerDraftClient.ts'
import { fetchLatestAnswerReflection } from './answerReflectionClient.ts'
import type { InquiryStore, OutgoingComment } from './inquiryStore.ts'
import { fetchInquiryKnowledgeSearch } from './knowledgeSearchClient.ts'
import { fetchInquiryLabels } from './labelConfirmClient.ts'
import {
  fetchReviewComments,
  postReclassifyInquiry,
  postReviewComment,
} from './reviewCommentClient.ts'
import { timeCommit } from './syncMetrics.ts'

export class RequestFailed extends Error {
  /** 0 when the server could not be reached. */
  readonly status: number
  constructor(result: { status: number; message: string }) {
    super(result.message)
    this.status = result.status
  }
}

export function must<T>(
  result: { ok: true; body: T } | { ok: false; status: number; message: string },
): T {
  if (!result.ok) {
    throw new RequestFailed(result)
  }
  return result.body
}

export const inquiryApi = {
  labels: fetchInquiryLabels,
  draft: fetchLatestAnswerDraft,
  comments: fetchReviewComments,
  search: fetchInquiryKnowledgeSearch,
  reflection: fetchLatestAnswerReflection,
  generate: postGenerateAnswerDraft,
  reclassify: postReclassifyInquiry,
  comment: postReviewComment,
}

export type InquiryApi = {
  [K in keyof typeof inquiryApi]: (
    input: Parameters<(typeof inquiryApi)[K]>[0],
  ) => ReturnType<(typeof inquiryApi)[K]>
}

const EVIDENCE_FRESH_MS = 60_000

/**
 * Reads each part on its own and shows it as soon as it arrives,
 * so slow evidence never holds back the question and the answer.
 */
export async function refreshInquiry(
  store: InquiryStore,
  inquiryId: string,
  options: { evidence?: boolean | 'if-old'; labelsConfirmed?: boolean } = {},
  api: InquiryApi = inquiryApi,
): Promise<void> {
  const ticket = store.ticket()
  const readEvidence = async () => {
    const { hits } = must(await api.search(inquiryId))
    store.receive(inquiryId, ticket, 'hits', hits)
    store.setLocal(inquiryId, { evidenceAt: Date.now() })
  }
  const known = store.get(inquiryId)
  const wantsEvidence =
    options.evidence === true ||
    known.hits === undefined ||
    (options.evidence === 'if-old' &&
      Date.now() - (known.evidenceAt ?? 0) > EVIDENCE_FRESH_MS)
  // When the list already says the labels are confirmed, there is no need to wait.
  const early = wantsEvidence && options.labelsConfirmed ? readEvidence() : null

  const settled = await Promise.allSettled([
    (async () => {
      const inquiry = must(await api.labels(inquiryId))
      store.receive(inquiryId, ticket, 'inquiry', inquiry)
      if (inquiry.labelConfirmationStatus !== 'confirmed') {
        store.receive(inquiryId, ticket, 'hits', [])
      } else if (wantsEvidence && !early) {
        await readEvidence()
      }
    })(),
    early,
    (async () => {
      const latest = await api.draft(inquiryId)
      const draft = !latest.ok && latest.status === 404 ? null : must(latest)
      if (!store.receive(inquiryId, ticket, 'draft', draft)) {
        return
      }
      if (draft?.status !== 'approved') {
        store.receive(inquiryId, ticket, 'reflection', null)
        return
      }
      const reflected = await api.reflection(draft.draftId)
      store.receive(
        inquiryId,
        ticket,
        'reflection',
        !reflected.ok && reflected.status === 404 ? null : must(reflected),
      )
    })(),
    (async () => {
      const { comments } = must(await api.comments(inquiryId))
      store.receive(inquiryId, ticket, 'comments', comments)
    })(),
  ])
  const failed = settled.find((result) => result.status === 'rejected')
  if (failed) {
    throw failed.reason
  }
}

/** Shown at once; the same id is used on resend so it cannot be posted twice. */
export async function sendComment(
  store: InquiryStore,
  inquiryId: string,
  comment: Omit<OutgoingComment, 'state'>,
  api: InquiryApi = inquiryApi,
): Promise<boolean> {
  const others = () =>
    store
      .get(inquiryId)
      .outbox.filter((item) => item.commentId !== comment.commentId)
  store.setLocal(inquiryId, {
    outbox: [...others(), { ...comment, state: 'sending' }],
  })
  try {
    const { commentId, draftId, actor, body, verdict, reason } = comment
    const saved = await timeCommit(async () =>
      must(
        await api.comment({ commentId, draftId, actor, body, verdict, reason }),
      ),
    )
    const known = store.get(inquiryId).comments ?? []
    store.commit(inquiryId, {
      comments: [
        ...known.filter((item) => item.commentId !== saved.commentId),
        saved,
      ],
    })
    store.setLocal(inquiryId, { outbox: others() })
    return true
  } catch {
    store.setLocal(inquiryId, {
      outbox: [...others(), { ...comment, state: 'failed' }],
    })
    return false
  }
}

export function discardComment(
  store: InquiryStore,
  inquiryId: string,
  commentId: string,
): void {
  store.setLocal(inquiryId, {
    outbox: store
      .get(inquiryId)
      .outbox.filter((item) => item.commentId !== commentId),
  })
}

/** Runs apart from the screen; the person can work on another inquiry meanwhile. */
export async function runInquiryJob(
  store: InquiryStore,
  inquiryId: string,
  job: { kind: 'generate'; actor: string } | { kind: 'reclassify' },
  api: InquiryApi = inquiryApi,
): Promise<void> {
  if (store.get(inquiryId).job) {
    return
  }
  store.setLocal(inquiryId, { job: job.kind, jobError: undefined })
  try {
    if (job.kind === 'generate') {
      const { draft } = must(
        await api.generate({ inquiryId, actor: job.actor }),
      )
      store.commit(inquiryId, { draft, reflection: null })
      // The answer is ready to read; the evidence may follow.
      store.setLocal(inquiryId, { job: undefined })
    } else {
      must(await api.reclassify(inquiryId))
    }
    await refreshInquiry(store, inquiryId, { evidence: true }, api)
  } catch (error) {
    store.setLocal(inquiryId, { jobError: error })
  } finally {
    store.setLocal(inquiryId, { job: undefined })
  }
}
