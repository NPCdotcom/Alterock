import { useCallback, useEffect, useRef, useState } from 'react'
import {
  fetchLatestAnswerDraft,
  patchEditAnswerDraft,
  postGenerateAnswerDraft,
  postReviewAnswerDraft,
  postSubmitAnswerDraft,
  type AnswerDraftView,
} from './answerDraftClient.ts'
import {
  fetchLatestAnswerReflection,
  postReflectAnswerDraft,
  type AnswerReflectionView,
} from './answerReflectionClient.ts'
import { AnswerSegment } from './AnswerSegment.tsx'
import { DecisionBar } from './DecisionBar.tsx'
import { EvidencePanel } from './EvidencePanel.tsx'
import { Icon } from './Icon.tsx'
import { t } from './i18n.ts'
import {
  fetchInquiryKnowledgeSearch,
  type KnowledgeSearchHit,
} from './knowledgeSearchClient.ts'
import {
  fetchInquiryLabels,
  postConfirmLabels,
  type InquiryLabelsView,
} from './labelConfirmClient.ts'
import { LabelStep } from './LabelStep.tsx'
import {
  postRetryPoisonJob,
  type OperationsInquiryRow,
} from './operationsDashboardClient.ts'
import {
  fetchReviewComments,
  postReclassifyInquiry,
  postReopenAnswerDraft,
  postReviewComment,
  type ReviewCommentView,
} from './reviewCommentClient.ts'
import { ReviewComments } from './ReviewComments.tsx'
import {
  applySegmentTexts,
  draftIsEditable,
  formatWhen,
  numberCitations,
  stageOfStatus,
} from './reviewWorkspaceModel.ts'
import { StageStamp } from './StageStamp.tsx'
import type { Locale } from './uiPreferences.ts'

type Loaded = {
  inquiry: InquiryLabelsView
  draft: AnswerDraftView | null
  comments: ReviewCommentView[]
  hits: KnowledgeSearchHit[]
  reflection: AnswerReflectionView | null
}

type Notice = { tone: 'ok' | 'error'; text: string; reload?: boolean }

class RequestFailed extends Error {
  readonly status: number
  constructor(result: { status: number; message: string }) {
    super(result.message)
    this.status = result.status
  }
}

function must<T>(
  result: { ok: true; body: T } | { ok: false; status: number; message: string },
): T {
  if (!result.ok) {
    throw new RequestFailed(result)
  }
  return result.body
}

async function loadInquiry(inquiryId: string): Promise<Loaded> {
  const [labels, latest, comments] = await Promise.all([
    fetchInquiryLabels(inquiryId),
    fetchLatestAnswerDraft(inquiryId),
    fetchReviewComments(inquiryId),
  ])
  const inquiry = must(labels)
  const draft = !latest.ok && latest.status === 404 ? null : must(latest)
  const [search, reflected] = await Promise.all([
    inquiry.labelConfirmationStatus === 'confirmed'
      ? fetchInquiryKnowledgeSearch(inquiryId)
      : null,
    draft?.status === 'approved'
      ? fetchLatestAnswerReflection(draft.draftId)
      : null,
  ])
  return {
    inquiry,
    draft,
    comments: must(comments).comments,
    hits: search ? must(search).hits : [],
    reflection:
      !reflected || (!reflected.ok && reflected.status === 404)
        ? null
        : must(reflected),
  }
}

export function InquiryDetail({
  inquiryId,
  row,
  companyName,
  actor,
  canApprove,
  replyMode,
  locale,
  onBack,
  onChanged,
  onDirtyChange,
}: {
  inquiryId: string
  row: OperationsInquiryRow | undefined
  companyName: string
  actor: string
  canApprove: boolean
  replyMode: 'mock' | 'live'
  locale: Locale
  onBack: () => void
  onChanged: () => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const [data, setData] = useState<Loaded | null>(null)
  const [title, setTitle] = useState('')
  const [texts, setTexts] = useState<string[]>([])
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [hot, setHot] = useState<string | null>(null)
  const alive = useRef(true)
  const section = useRef<HTMLElement>(null)

  const describe = useCallback(
    (error: unknown): Notice => {
      if (!(error instanceof RequestFailed)) {
        return { tone: 'error', text: t(locale, 'errNetwork'), reload: true }
      }
      if (error.status === 409) {
        return { tone: 'error', text: t(locale, 'errStale'), reload: true }
      }
      if (error.status === 403) {
        return { tone: 'error', text: t(locale, 'errForbidden') }
      }
      return {
        tone: 'error',
        text: t(locale, 'errGeneric', { reason: error.message }),
      }
    },
    [locale],
  )

  const showDraft = useCallback((draft: AnswerDraftView | null) => {
    setTitle(draft?.title ?? '')
    setTexts(draft?.segments.map((segment) => segment.text) ?? [])
  }, [])

  const reload = useCallback(async () => {
    const next = await loadInquiry(inquiryId)
    if (alive.current) {
      setData(next)
      showDraft(next.draft)
    }
  }, [inquiryId, showDraft])

  useEffect(() => {
    alive.current = true
    section.current?.focus({ preventScroll: true })
    reload().catch((error: unknown) => {
      if (alive.current) {
        setNotice(describe(error))
      }
    })
    return () => {
      alive.current = false
    }
    // Loading depends on the inquiry only; a language change must not drop edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload])

  const draft = data?.draft ?? null
  const editable = draftIsEditable(draft?.status)
  const dirty =
    draft !== null &&
    (title !== draft.title ||
      draft.segments.some((segment, index) => segment.text !== texts[index]))

  useEffect(() => {
    onDirtyChange(dirty)
    return () => onDirtyChange(false)
  }, [dirty, onDirtyChange])

  /** One action at a time; every failure becomes a message on screen. */
  async function run(action: () => Promise<Notice | null>): Promise<boolean> {
    setBusy(true)
    setNotice(null)
    let done = false
    try {
      const next = await action()
      done = true
      if (alive.current) {
        setNotice(next)
      }
    } catch (error) {
      if (alive.current) {
        setNotice(describe(error))
      }
    }
    if (alive.current) {
      setBusy(false)
    }
    onChanged()
    return done
  }

  const ok = (text: string): Notice => ({ tone: 'ok', text })

  function putDraft(next: AnswerDraftView) {
    if (alive.current) {
      setData((current) => (current ? { ...current, draft: next } : current))
      showDraft(next)
    }
  }

  /** Decisions always apply to the text on screen, so unsaved edits go first. */
  async function saveEdits(current: AnswerDraftView): Promise<AnswerDraftView> {
    if (!dirty) {
      return current
    }
    if (texts.some((text) => !text.trim())) {
      throw new RequestFailed({
        status: 400,
        message: t(locale, 'answerEmptyText'),
      })
    }
    const saved = must(
      await patchEditAnswerDraft({
        draftId: current.draftId,
        actor,
        title: title.trim() || current.title,
        segments: applySegmentTexts(current.segments, texts),
        expectedUpdatedAt: current.updatedAt,
      }),
    ).draft
    putDraft(saved)
    return saved
  }

  function generate() {
    if (draft && !window.confirm(t(locale, 'answerRegenerateConfirm'))) {
      return
    }
    setGenerating(true)
    void run(async () => {
      must(await postGenerateAnswerDraft({ inquiryId, actor }))
      await reload()
      return null
    }).finally(() => {
      if (alive.current) {
        setGenerating(false)
      }
    })
  }

  function decide(decision: 'approve' | 'reject', note?: string) {
    if (!draft) return
    void run(async () => {
      const latest = await saveEdits(draft)
      const result = must(
        await postReviewAnswerDraft({
          draftId: latest.draftId,
          actor,
          decision,
          note,
          expectedUpdatedAt: latest.updatedAt,
        }),
      )
      putDraft(result.draft)
      return result.knowledge?.status === 'failed'
        ? {
            tone: 'error',
            text: t(locale, 'draftKnowledgeFailed', {
              reason: result.knowledge.message ?? '',
            }),
          }
        : null
    })
  }

  const numbers = numberCitations(draft?.segments ?? [])
  const stage = stageOfStatus(draft?.status)
  const inquiry = data?.inquiry
  const confirmed = inquiry?.labelConfirmationStatus === 'confirmed'
  const failedJobs = row?.jobs.filter((job) => job.state === 'poison') ?? []
  const hover = { hot, setHot }

  return (
    <section
      ref={section}
      tabIndex={-1}
      className={`detail stage-${stage}`}
      aria-label={inquiry?.title ?? row?.title ?? t(locale, 'detailLoading')}
      aria-busy={busy || !data}
    >
      <div className="detail__scroll">
        <div className="detail__main">
          <header className="detail__head">
            <button
              type="button"
              className="back"
              title={t(locale, 'back')}
              aria-label={t(locale, 'back')}
              onClick={onBack}
            >
              <Icon name="back" />
            </button>
            <span>
              {[
                companyName,
                inquiry?.issueKey ?? row?.issueKey,
                row ? formatWhen(row.createdAt, locale) : '',
              ]
                .filter(Boolean)
                .join('　')}
            </span>
          </header>

          {notice ? (
            <div
              className={`notice notice--${notice.tone}`}
              role={notice.tone === 'error' ? 'alert' : 'status'}
            >
              <Icon name={notice.tone === 'error' ? 'alert' : 'ok'} />
              <span>{notice.text}</span>
              {notice.reload ? (
                <button
                  type="button"
                  className="button button--plain"
                  onClick={() => {
                    void run(async () => {
                      await reload()
                      return null
                    })
                  }}
                >
                  {t(locale, 'errReload')}
                </button>
              ) : null}
            </div>
          ) : null}

          {failedJobs.length > 0 ? (
            <div className="notice notice--error">
              <Icon name="alert" />
              <span>{t(locale, 'jobFailed')}</span>
              <button
                type="button"
                className="button button--plain"
                disabled={busy}
                onClick={() => {
                  void run(async () => {
                    for (const job of failedJobs) {
                      must(await postRetryPoisonJob({ jobId: job.jobId, actor }))
                    }
                    return null
                  })
                }}
              >
                {t(locale, 'opsRetry')}
              </button>
            </div>
          ) : null}

          {!data || !inquiry ? (
            notice ? null : (
              <p className="quiet">{t(locale, 'detailLoading')}</p>
            )
          ) : (
            <>
              <div className="bubble bubble--ask">
                <h2>{inquiry.title}</h2>
                <p className="bubble__body">
                  {inquiry.body.trim() || t(locale, 'reviewQuestionEmpty')}
                </p>
                {confirmed && inquiry.labels.length > 0 ? (
                  <p className="tags">
                    {inquiry.labels.map((label) => (
                      <span key={label.labelId}>{label.labelKey}</span>
                    ))}
                  </p>
                ) : null}
              </div>

              {!confirmed ? (
                <LabelStep
                  key={inquiry.labels.map((label) => label.labelId).join()}
                  inquiry={inquiry}
                  busy={busy}
                  locale={locale}
                  onConfirm={(labels) => {
                    void run(async () => {
                      must(await postConfirmLabels({ inquiryId, actor, labels }))
                      await reload()
                      return null
                    })
                  }}
                  onReclassify={() => {
                    void run(async () => {
                      must(await postReclassifyInquiry(inquiryId))
                      await reload()
                      return ok(t(locale, 'labelsChanged'))
                    })
                  }}
                />
              ) : null}

              <div className="bubble bubble--answer">
                <div className="bubble__head">
                  <span className="bubble__by">
                    <Icon name="spark" />
                    {t(locale, 'answerTitle')}
                  </span>
                  <StageStamp stage={stage} locale={locale} />
                </div>
                {generating ? (
                  <p className="quiet" role="status">
                    {t(locale, 'answerGenerating')}
                  </p>
                ) : draft ? (
                  <>
                    <input
                      className="answer-title"
                      value={title}
                      readOnly={!editable || busy}
                      aria-label={t(locale, 'draftTitleField')}
                      onChange={(event) => setTitle(event.target.value)}
                    />
                    <div className="answer-text">
                      {draft.segments.map((segment, index) => (
                        <AnswerSegment
                          key={segment.segmentId}
                          segment={segment}
                          text={texts[index] ?? segment.text}
                          numbers={numbers}
                          editable={editable && !busy}
                          hover={hover}
                          locale={locale}
                          onChange={(text) =>
                            setTexts((current) =>
                              current.map((old, i) => (i === index ? text : old)),
                            )
                          }
                        />
                      ))}
                    </div>
                    {draft.status === 'rejected' && draft.decisionNote ? (
                      <p className="decision-note">
                        <b>{t(locale, 'decidedNote')}</b>
                        {draft.decisionNote}
                      </p>
                    ) : null}
                    {editable ? (
                      <span className="bubble__pen">
                        <Icon name="pen" />
                      </span>
                    ) : null}
                  </>
                ) : (
                  <div className="answer-empty">
                    <p className="quiet">
                      {t(
                        locale,
                        confirmed ? 'prepNoAnswer' : 'answerNeedLabels',
                      )}
                    </p>
                    {confirmed ? (
                      <button
                        type="button"
                        className="button button--primary"
                        disabled={busy}
                        onClick={generate}
                      >
                        <Icon name="spark" />
                        {t(locale, 'answerGenerate')}
                      </button>
                    ) : null}
                  </div>
                )}
              </div>

              <ReviewComments
                comments={data.comments}
                actor={actor}
                canPost={draft !== null}
                busy={busy}
                locale={locale}
                onPost={(input) =>
                  run(async () => {
                    const comment = must(
                      await postReviewComment({
                        ...input,
                        draftId: draft!.draftId,
                        actor,
                      }),
                    )
                    if (alive.current) {
                      setData((current) =>
                        current
                          ? {
                              ...current,
                              comments: [...current.comments, comment],
                            }
                          : current,
                      )
                    }
                    return null
                  })
                }
              />
            </>
          )}
        </div>
        {data ? (
          <EvidencePanel
            hits={data.hits}
            numbers={numbers}
            labelsConfirmed={confirmed}
            hover={hover}
            locale={locale}
          />
        ) : null}
      </div>

      {data && draft && !generating ? (
        <DecisionBar
          key={draft.status}
          draft={draft}
          reflection={data.reflection}
          issueKey={data.inquiry.issueKey}
          actor={actor}
          canApprove={canApprove}
          replyMode={replyMode}
          dirty={dirty}
          busy={busy}
          locale={locale}
          onSave={() => {
            void run(async () => {
              await saveEdits(draft)
              return ok(t(locale, 'answerSaved'))
            })
          }}
          onRegenerate={generate}
          onSubmit={() => {
            void run(async () => {
              const latest = await saveEdits(draft)
              putDraft(
                must(
                  await postSubmitAnswerDraft({
                    draftId: latest.draftId,
                    actor,
                  }),
                ).draft,
              )
              return ok(t(locale, 'answerSubmitted'))
            })
          }}
          onDecide={decide}
          onUndo={() => {
            void run(async () => {
              must(await postReopenAnswerDraft({ draftId: draft.draftId, actor }))
              await reload()
              return ok(t(locale, 'undone'))
            })
          }}
          onReply={() => {
            void run(async () => {
              const { reflection } = must(
                await postReflectAnswerDraft({ draftId: draft.draftId, actor }),
              )
              if (alive.current) {
                setData((current) =>
                  current ? { ...current, reflection } : current,
                )
              }
              return reflection.status === 'failed'
                ? { tone: 'error', text: t(locale, 'replyFailed') }
                : null
            })
          }}
        />
      ) : null}
    </section>
  )
}
