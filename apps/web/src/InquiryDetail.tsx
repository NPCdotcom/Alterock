import { useCallback, useEffect, useRef, useState } from 'react'
import {
  postReviewAnswerDraft,
  postSubmitAnswerDraft,
} from './answerDraftClient.ts'
import { postReflectAnswerDraft } from './answerReflectionClient.ts'
import { AnswerSegment } from './AnswerSegment.tsx'
import { DecisionBar } from './DecisionBar.tsx'
import { DraftHistory } from './DraftHistory.tsx'
import { EvidencePanel } from './EvidencePanel.tsx'
import { Icon } from './Icon.tsx'
import { t } from './i18n.ts'
import { inquiryStore } from './inquiryStore.ts'
import {
  discardComment,
  must,
  refreshInquiry,
  RequestFailed,
  runInquiryJob,
  sendComment,
} from './inquirySync.ts'
import { postConfirmLabels } from './labelConfirmClient.ts'
import { LabelStep } from './LabelStep.tsx'
import {
  postRetryPoisonJob,
  type OperationsInquiryRow,
} from './operationsDashboardClient.ts'
import { postReopenAnswerDraft } from './reviewCommentClient.ts'
import { reasonLabel } from './reviewReason.ts'
import { ReviewComments } from './ReviewComments.tsx'
import {
  draftIsEditable,
  formatWhen,
  numberCitations,
  rowIsAhead,
  stageOfStatus,
} from './reviewWorkspaceModel.ts'
import { StageStamp } from './StageStamp.tsx'
import { measureReaction, timeCommit } from './syncMetrics.ts'
import type { Locale } from './uiPreferences.ts'
import { useDraftEdits } from './useDraftEdits.ts'
import { useInquiryEntry } from './useInquiryEntry.ts'

type Notice = { tone: 'ok' | 'error'; text: string; reload?: boolean }

/** Asked before leaving; flush is null when only the person can decide to save. */
export type LeaveGuard = { flush: (() => Promise<boolean>) | null }

function describe(error: unknown, locale: Locale): Notice {
  if (!(error instanceof RequestFailed) || error.status === 0) {
    return { tone: 'error', text: t(locale, 'errNetwork'), reload: true }
  }
  if (error.message === 'empty_text') {
    return { tone: 'error', text: t(locale, 'answerEmptyText') }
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
  onGuardChange,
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
  onGuardChange: (guard: LeaveGuard | null) => void
}) {
  const entry = useInquiryEntry(inquiryId)
  const { inquiry, draft, comments, hits, reflection, outbox, job } = entry
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState(false)
  const [hot, setHot] = useState<string | null>(null)
  const alive = useRef(true)
  const section = useRef<HTMLElement>(null)
  const labelsConfirmed = row?.labelConfirmationStatus === 'confirmed'

  const fail = useCallback(
    (error: unknown) => {
      if (error instanceof RequestFailed && error.status === 409) {
        // Bring in the other person's version so the screen can say so.
        refreshInquiry(inquiryStore, inquiryId).catch(() => undefined)
      }
      if (alive.current) {
        setNotice(describe(error, locale))
      }
    },
    [inquiryId, locale],
  )

  const edits = useDraftEdits({
    inquiryId,
    draft,
    actor,
    paused: busy,
    onSaved: onChanged,
    onError: fail,
  })
  const { dirty, conflict, automatic, save, discard } = edits

  const firstLoad = useRef({ labelsConfirmed, fail })
  useEffect(() => {
    alive.current = true
    const { labelsConfirmed, fail } = firstLoad.current
    section.current?.focus({ preventScroll: true })
    refreshInquiry(inquiryStore, inquiryId, {
      evidence: 'if-old',
      labelsConfirmed,
    }).catch(fail)
    return () => {
      alive.current = false
    }
  }, [inquiryId])

  // The list is checked regularly; read the rest only when it shows news.
  useEffect(() => {
    const known = inquiryStore.get(inquiryId)
    if (!row || known.job || !rowIsAhead(row, known)) {
      return
    }
    const before = known.draft?.updatedAt
    refreshInquiry(inquiryStore, inquiryId, {
      evidence:
        row.labelConfirmationStatus !== known.inquiry?.labelConfirmationStatus,
    })
      .then(() => {
        const after = inquiryStore.get(inquiryId).draft?.updatedAt
        if (alive.current && before && after && after > before) {
          setNotice({ tone: 'ok', text: t(locale, 'answerChangedByOther') })
        }
      })
      .catch(() => undefined)
  }, [row, inquiryId, locale])

  useEffect(() => {
    onGuardChange(
      dirty
        ? {
            flush:
              automatic && !conflict
                ? () =>
                    save().then(
                      () => true,
                      () => false,
                    )
                : null,
          }
        : null,
    )
    return () => onGuardChange(null)
  }, [dirty, automatic, conflict, save, onGuardChange])

  /** Decisions wait for the database: the screen never claims more than it knows. */
  async function decideNow(action: () => Promise<Notice | null>) {
    measureReaction()
    setBusy(true)
    setNotice(null)
    try {
      const next = await action()
      if (alive.current) {
        setNotice(next)
      }
    } catch (error) {
      fail(error)
    }
    if (alive.current) {
      setBusy(false)
    }
    onChanged()
  }

  const ok = (text: string): Notice => ({ tone: 'ok', text })

  /** The version on screen, saved if needed. */
  async function savedDraft() {
    await save()
    return inquiryStore.get(inquiryId).draft!
  }

  function startJob(next: Parameters<typeof runInquiryJob>[2]) {
    measureReaction()
    setNotice(null)
    void runInquiryJob(inquiryStore, inquiryId, next).then(onChanged)
  }

  function post(comment: Omit<Parameters<typeof sendComment>[2], 'state'>) {
    measureReaction()
    void sendComment(inquiryStore, inquiryId, comment).then((sent) => {
      if (sent) {
        onChanged()
      }
    })
  }

  function reload() {
    discard()
    inquiryStore.setLocal(inquiryId, { jobError: undefined })
    void decideNow(async () => {
      await refreshInquiry(inquiryStore, inquiryId, { evidence: true })
      return null
    })
  }

  const editable = draftIsEditable(draft?.status)
  const numbers = numberCitations(draft?.segments ?? [])
  const stage = stageOfStatus(
    draft === undefined ? row?.answer?.status : draft?.status,
  )
  const confirmed = inquiry
    ? inquiry.labelConfirmationStatus === 'confirmed'
    : labelsConfirmed
  const failedJobs = row?.jobs.filter((item) => item.state === 'poison') ?? []
  const hover = { hot, setHot }
  const shownNotice: Notice | null = conflict
    ? { tone: 'error', text: t(locale, 'errStaleEdits'), reload: true }
    : entry.jobError
      ? describe(entry.jobError, locale)
      : notice

  return (
    <section
      ref={section}
      tabIndex={-1}
      className={`detail stage-${stage}`}
      aria-label={inquiry?.title ?? row?.title ?? t(locale, 'detailLoading')}
      aria-busy={busy || !inquiry}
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

          {shownNotice ? (
            <div
              className={`notice notice--${shownNotice.tone}`}
              role={shownNotice.tone === 'error' ? 'alert' : 'status'}
            >
              <Icon name={shownNotice.tone === 'error' ? 'alert' : 'ok'} />
              <span>{shownNotice.text}</span>
              {shownNotice.reload ? (
                <button
                  type="button"
                  className="button button--plain"
                  disabled={busy}
                  onClick={reload}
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
                  void decideNow(async () => {
                    for (const item of failedJobs) {
                      must(
                        await postRetryPoisonJob({ jobId: item.jobId, actor }),
                      )
                    }
                    return null
                  })
                }}
              >
                {t(locale, 'opsRetry')}
              </button>
            </div>
          ) : null}

          <div className="bubble bubble--ask">
            <h2>{inquiry?.title ?? row?.title ?? t(locale, 'detailLoading')}</h2>
            <p className="bubble__body">
              {inquiry
                ? inquiry.body.trim() || t(locale, 'reviewQuestionEmpty')
                : t(locale, 'detailLoading')}
            </p>
            {inquiry && confirmed && inquiry.labels.length > 0 ? (
              <p className="tags">
                {inquiry.labels.map((label) => (
                  <span key={label.labelId}>{label.displayName}</span>
                ))}
              </p>
            ) : null}
          </div>

          {inquiry && !confirmed ? (
            <LabelStep
              key={inquiry.labels.map((label) => label.labelId).join()}
              inquiry={inquiry}
              working={job === 'reclassify'}
              busy={busy || job !== undefined}
              locale={locale}
              onConfirm={(labels) => {
                void decideNow(async () => {
                  must(
                    await timeCommit(() =>
                      postConfirmLabels({ inquiryId, actor, labels }),
                    ),
                  )
                  await refreshInquiry(inquiryStore, inquiryId, {
                    evidence: true,
                    labelsConfirmed: true,
                  })
                  return null
                })
              }}
              onReclassify={() => startJob({ kind: 'reclassify' })}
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
            {job === 'generate' ? (
              <p className="quiet" role="status">
                {t(locale, 'answerGenerating')}
              </p>
            ) : draft ? (
              <>
                <input
                  className="answer-title"
                  value={edits.title}
                  readOnly={!editable || busy}
                  aria-label={t(locale, 'draftTitleField')}
                  onChange={(event) =>
                    edits.change({ title: event.target.value })
                  }
                />
                <div className="answer-text">
                  {draft.segments.map((segment, index) => (
                    <AnswerSegment
                      key={segment.segmentId}
                      segment={segment}
                      text={edits.texts[index] ?? segment.text}
                      numbers={numbers}
                      editable={editable && !busy}
                      hover={hover}
                      locale={locale}
                      onChange={(text) =>
                        edits.change({
                          texts: edits.texts.map((old, i) =>
                            i === index ? text : old,
                          ),
                        })
                      }
                    />
                  ))}
                </div>
                {draft.status === 'rejected' &&
                (draft.decisionNote || draft.decisionReason) ? (
                  <p className="decision-note">
                    <b>{t(locale, 'decidedNote')}</b>
                    {[
                      draft.decisionReason &&
                        t(locale, reasonLabel(draft.decisionReason)),
                      draft.decisionNote,
                    ]
                      .filter(Boolean)
                      .join('：')}
                  </p>
                ) : null}
                {editable ? (
                  <span className="bubble__pen">
                    <Icon name="pen" />
                  </span>
                ) : null}
              </>
            ) : draft === undefined ? (
              <p className="quiet">
                {row?.answer?.excerpt || t(locale, 'detailLoading')}
              </p>
            ) : (
              <div className="answer-empty">
                <p className="quiet">
                  {t(locale, confirmed ? 'prepNoAnswer' : 'answerNeedLabels')}
                </p>
                {confirmed ? (
                  <button
                    type="button"
                    className="button button--primary"
                    disabled={busy || job !== undefined}
                    onClick={() => startJob({ kind: 'generate', actor })}
                  >
                    <Icon name="spark" />
                    {t(locale, 'answerGenerate')}
                  </button>
                ) : null}
              </div>
            )}
          </div>

          {draft && job !== 'generate' ? (
            <DraftHistory
              inquiryId={inquiryId}
              version={`${draft.status} ${draft.updatedAt}`}
              locale={locale}
            />
          ) : null}

          <ReviewComments
            comments={comments}
            outbox={outbox}
            actor={actor}
            draftId={draft?.draftId}
            locale={locale}
            onPost={post}
            onDiscard={(commentId) =>
              discardComment(inquiryStore, inquiryId, commentId)
            }
          />
        </div>
        <EvidencePanel
          hits={hits}
          numbers={numbers}
          labelsConfirmed={confirmed}
          hover={hover}
          locale={locale}
        />
      </div>

      {draft && job !== 'generate' ? (
        <DecisionBar
          key={draft.status}
          draft={draft}
          reflection={reflection}
          issueKey={inquiry?.issueKey ?? row?.issueKey ?? ''}
          actor={actor}
          canApprove={canApprove}
          replyMode={replyMode}
          dirty={dirty}
          conflict={conflict}
          manualSave={!automatic || edits.saveState === 'failed'}
          saveState={edits.saveState}
          busy={busy}
          locale={locale}
          onSave={() => {
            void decideNow(async () => {
              await save()
              return null
            })
          }}
          onRegenerate={() => {
            if (window.confirm(t(locale, 'answerRegenerateConfirm'))) {
              discard()
              startJob({ kind: 'generate', actor })
            }
          }}
          onSubmit={() => {
            void decideNow(async () => {
              const latest = await savedDraft()
              const result = must(
                await timeCommit(() =>
                  postSubmitAnswerDraft({ draftId: latest.draftId, actor }),
                ),
              )
              inquiryStore.commit(inquiryId, { draft: result.draft })
              return ok(t(locale, 'answerSubmitted'))
            })
          }}
          onDecide={(decision, note, reason) => {
            void decideNow(async () => {
              const latest = await savedDraft()
              const result = must(
                await timeCommit(() =>
                  postReviewAnswerDraft({
                    draftId: latest.draftId,
                    actor,
                    decision,
                    note,
                    reason,
                    expectedUpdatedAt: latest.updatedAt,
                  }),
                ),
              )
              inquiryStore.commit(inquiryId, {
                draft: result.draft,
                reflection: null,
              })
              return result.knowledge?.status === 'failed'
                ? {
                    tone: 'error',
                    text: t(locale, 'draftKnowledgeFailed', {
                      reason: result.knowledge.message ?? '',
                    }),
                  }
                : null
            })
          }}
          onUndo={() => {
            void decideNow(async () => {
              const result = must(
                await timeCommit(() =>
                  postReopenAnswerDraft({ draftId: draft.draftId, actor }),
                ),
              )
              inquiryStore.commit(inquiryId, { draft: result.draft })
              return ok(t(locale, 'undone'))
            })
          }}
          onReply={() => {
            void decideNow(async () => {
              const result = must(
                await timeCommit(() =>
                  postReflectAnswerDraft({ draftId: draft.draftId, actor }),
                ),
              )
              inquiryStore.commit(inquiryId, { reflection: result.reflection })
              return result.reflection.status === 'failed'
                ? { tone: 'error', text: t(locale, 'replyFailed') }
                : null
            })
          }}
        />
      ) : null}
    </section>
  )
}
