import { useEffect, useState } from 'react'
import {
  DEFAULT_SERVICE_OPERATOR_ACTOR,
  explicitActorOrUndefined,
} from './actorDefaults.ts'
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
import { useAuth } from './AuthContext.tsx'
import { useDebugMode } from './DebugModeContext.tsx'
import { Field } from './Field.tsx'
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
import { useLocale } from './LocaleContext.tsx'
import {
  fetchCatalog,
  fetchOperationsInquiries,
  pickDefaultTenantId,
  type OperationsInquiryRow,
} from './operationsDashboardClient.ts'
import {
  applySegmentTexts,
  draftCanReflect,
  draftCanReview,
  draftCanSubmit,
  draftIsEditable,
} from './reviewWorkspaceModel.ts'

export function ReviewWorkspace() {
  const locale = useLocale()
  const auth = useAuth()
  const debugMode = useDebugMode()
  const [tenantId, setTenantId] = useState('')
  const [rows, setRows] = useState<OperationsInquiryRow[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [inquiry, setInquiry] = useState<InquiryLabelsView | null>(null)
  const [draft, setDraft] = useState<AnswerDraftView | null>(null)
  const [titleEdit, setTitleEdit] = useState('')
  const [segmentTexts, setSegmentTexts] = useState<string[]>([])
  const [hits, setHits] = useState<KnowledgeSearchHit[]>([])
  const [searchNote, setSearchNote] = useState<string | null>(null)
  const [reviewNote, setReviewNote] = useState('')
  const [reflection, setReflection] = useState<AnswerReflectionView | null>(
    null,
  )
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [listLoaded, setListLoaded] = useState(false)

  const actor =
    explicitActorOrUndefined(auth.suggestedActor ?? '') ??
    DEFAULT_SERVICE_OPERATOR_ACTOR
  const canApprove = auth.canApproveReflect || !auth.principal
  const canReflect = draftCanReflect(draft?.status) && canApprove

  useEffect(() => {
    if (auth.loading) {
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const catalog = await fetchCatalog()
        if (cancelled) {
          return
        }
        if (!catalog.ok) {
          setMessage(catalog.message)
          setListLoaded(true)
          return
        }
        const nextTenantId = pickDefaultTenantId(
          catalog.body.tenants,
          catalog.body.defaultTenantId,
          debugMode,
        )
        setTenantId(nextTenantId)
        const list = await fetchOperationsInquiries({
          tenantId: nextTenantId || undefined,
          focus: 'all',
        })
        if (cancelled) {
          return
        }
        setListLoaded(true)
        if (!list.ok) {
          setRows([])
          setMessage(list.message)
          return
        }
        setRows(list.body.rows)
      } catch (error) {
        if (!cancelled) {
          setListLoaded(true)
          setMessage(error instanceof Error ? error.message : 'load failed')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [auth.loading, debugMode])

  async function loadInquiry(inquiryId: string) {
    setBusy(true)
    setMessage(null)
    setSearchNote(null)
    setHits([])
    setReflection(null)
    setReviewNote('')
    try {
      const labels = await fetchInquiryLabels(inquiryId)
      if (!labels.ok) {
        setInquiry(null)
        setDraft(null)
        setMessage(labels.message)
        return
      }
      setInquiry(labels.body)
      const latest = await fetchLatestAnswerDraft(inquiryId)
      if (latest.ok) {
        setDraft(latest.body)
        setTitleEdit(latest.body.title)
        setSegmentTexts(latest.body.segments.map((segment) => segment.text))
        if (latest.body.status === 'approved') {
          const reflected = await fetchLatestAnswerReflection(latest.body.draftId)
          setReflection(reflected.ok ? reflected.body : null)
        }
      } else {
        setDraft(null)
        setTitleEdit('')
        setSegmentTexts([])
      }
      if (labels.body.labelConfirmationStatus === 'confirmed') {
        const search = await fetchInquiryKnowledgeSearch(inquiryId)
        if (search.ok) {
          setHits(search.body.hits)
          setSearchNote(
            search.body.hits.length === 0
              ? t(locale, 'reviewEvidenceEmpty')
              : null,
          )
        } else {
          setSearchNote(search.message)
        }
      } else {
        setSearchNote(t(locale, 'reviewEvidenceNeedLabels'))
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'load failed')
    } finally {
      setBusy(false)
    }
  }

  async function onSelect(inquiryId: string) {
    setSelectedId(inquiryId)
    await loadInquiry(inquiryId)
  }

  async function onConfirmLabels() {
    if (!inquiry) {
      return
    }
    setBusy(true)
    const result = await postConfirmLabels({
      inquiryId: inquiry.inquiryId,
      actor,
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    await loadInquiry(inquiry.inquiryId)
    setMessage(t(locale, 'labelStatus', { status: result.body.status }))
  }

  async function onGenerate() {
    if (!inquiry) {
      return
    }
    setBusy(true)
    const result = await postGenerateAnswerDraft({
      inquiryId: inquiry.inquiryId,
      actor,
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setDraft(result.body.draft)
    setTitleEdit(result.body.draft.title)
    setSegmentTexts(result.body.draft.segments.map((segment) => segment.text))
    setMessage(t(locale, 'draftStatus', { status: result.body.status }))
  }

  async function onSaveDraft() {
    if (!draft) {
      return
    }
    setBusy(true)
    const result = await patchEditAnswerDraft({
      draftId: draft.draftId,
      actor,
      title: titleEdit.trim() || draft.title,
      segments: applySegmentTexts(draft.segments, segmentTexts),
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setDraft(result.body.draft)
    setTitleEdit(result.body.draft.title)
    setSegmentTexts(result.body.draft.segments.map((segment) => segment.text))
    setMessage(t(locale, 'draftStatus', { status: result.body.status }))
  }

  async function onSubmit() {
    if (!draft) {
      return
    }
    setBusy(true)
    const result = await postSubmitAnswerDraft({
      draftId: draft.draftId,
      actor,
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setDraft(result.body.draft)
    setMessage(t(locale, 'draftStatus', { status: result.body.status }))
  }

  async function onReview(decision: 'approve' | 'reject') {
    if (!draft) {
      return
    }
    if (decision === 'approve' && !canApprove) {
      setMessage(t(locale, 'reviewNeedApprover'))
      return
    }
    setBusy(true)
    const result = await postReviewAnswerDraft({
      draftId: draft.draftId,
      actor,
      decision,
      note: reviewNote.trim() || undefined,
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setDraft(result.body.draft)
    setMessage(t(locale, 'draftStatus', { status: result.body.status }))
  }

  async function onReflect() {
    if (!draft || !canReflect) {
      setMessage(t(locale, 'authNeedApprover'))
      return
    }
    setBusy(true)
    const result = await postReflectAnswerDraft({
      draftId: draft.draftId,
      actor,
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setReflection(result.body.reflection)
    setMessage(t(locale, 'reflectionStatus', { status: result.body.status }))
  }

  const editable = draftIsEditable(draft?.status)

  return (
    <section className="review-workspace" aria-label={t(locale, 'reviewTitle')}>
      <div className="review-workspace__list">
        <h2 className="panel__title">{t(locale, 'reviewListTitle')}</h2>
        <p className="panel__lead">{t(locale, 'reviewListLead')}</p>
        {!listLoaded ? (
          <p className="panel__empty">{t(locale, 'reviewListLoading')}</p>
        ) : null}
        {listLoaded && rows.length === 0 ? (
          <p className="panel__empty">{t(locale, 'reviewListEmpty')}</p>
        ) : null}
        <ul className="list-plain">
          {rows.map((row) => (
            <li key={row.inquiryId}>
              <button
                type="button"
                className={
                  row.inquiryId === selectedId
                    ? 'review-workspace__item review-workspace__item--active'
                    : 'review-workspace__item'
                }
                onClick={() => {
                  void onSelect(row.inquiryId)
                }}
              >
                <span className="list-row__title">
                  {row.issueKey} · {row.title}
                </span>
                <span className="list-row__meta">
                  {row.state} · {row.labelConfirmationStatus}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="review-workspace__main">
        <h2 className="panel__title">{t(locale, 'reviewTitle')}</h2>
        <p className="panel__lead">{t(locale, 'reviewLead')}</p>
        {message ? <p className="panel__message">{message}</p> : null}
        {!inquiry ? (
          <p className="panel__empty">{t(locale, 'reviewPickEmpty')}</p>
        ) : (
          <>
            <article className="review-slot">
              <h3>{t(locale, 'reviewQuestionTitle')}</h3>
              <p className="review-slot__meta">
                {inquiry.issueKey} · {inquiry.labelConfirmationStatus}
                {tenantId ? ` · ${tenantId}` : ''}
              </p>
              <p className="review-slot__title">{inquiry.title}</p>
              <p className="review-slot__body">
                {inquiry.body.trim()
                  ? inquiry.body
                  : t(locale, 'reviewQuestionEmpty')}
              </p>
              {inquiry.labelConfirmationStatus === 'proposed' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void onConfirmLabels()
                  }}
                >
                  {t(locale, 'labelConfirm')}
                </button>
              ) : null}
            </article>

            <article className="review-slot">
              <h3>{t(locale, 'reviewDraftTitle')}</h3>
              <div className="panel__actions">
                <button
                  type="button"
                  disabled={
                    busy || inquiry.labelConfirmationStatus !== 'confirmed'
                  }
                  onClick={() => {
                    void onGenerate()
                  }}
                >
                  {t(locale, 'draftGenerate')}
                </button>
                <button
                  type="button"
                  disabled={busy || !draft || !editable}
                  onClick={() => {
                    void onSaveDraft()
                  }}
                >
                  {t(locale, 'reviewSaveDraft')}
                </button>
                <button
                  type="button"
                  disabled={busy || !draftCanSubmit(draft?.status)}
                  onClick={() => {
                    void onSubmit()
                  }}
                >
                  {t(locale, 'draftSubmit')}
                </button>
              </div>
              {!draft ? (
                <p className="panel__empty">{t(locale, 'reviewDraftEmpty')}</p>
              ) : (
                <div className="review-draft">
                  <p className="review-slot__meta">
                    {draft.status}
                    {draft.decidedBy
                      ? ` · ${t(locale, 'draftDecidedBy', { actor: draft.decidedBy })}`
                      : ''}
                  </p>
                  {draft.decisionNote ? (
                    <p className="review-slot__meta">
                      {t(locale, 'reviewDecisionNote')}: {draft.decisionNote}
                    </p>
                  ) : null}
                  <Field label={t(locale, 'draftTitleField')}>
                    <input
                      value={titleEdit}
                      disabled={!editable || busy}
                      onChange={(event) => setTitleEdit(event.target.value)}
                    />
                  </Field>
                  {draft.segments.map((segment, index) => (
                    <Field
                      key={segment.segmentId}
                      label={`${segment.kind}`}
                    >
                      <textarea
                        rows={4}
                        value={segmentTexts[index] ?? segment.text}
                        disabled={!editable || busy}
                        onChange={(event) => {
                          const next = [...segmentTexts]
                          next[index] = event.target.value
                          setSegmentTexts(next)
                        }}
                      />
                    </Field>
                  ))}
                </div>
              )}
            </article>

            <details className="review-slot">
              <summary>{t(locale, 'reviewEvidenceTitle')}</summary>
              <p className="panel__lead">{t(locale, 'reviewEvidenceLead')}</p>
              <ul>
                {inquiry.labels.map((label) => (
                  <li key={label.labelId}>
                    {label.labelKey} ({label.confidence})
                  </li>
                ))}
              </ul>
              {searchNote ? <p className="panel__empty">{searchNote}</p> : null}
              <ul className="review-evidence">
                {hits.map((hit) => (
                  <li key={hit.documentId}>
                    <strong>{hit.citation.title}</strong>
                    <p>{hit.citation.excerpt}</p>
                  </li>
                ))}
              </ul>
              {draft?.searchCriteriaLabelKeys.length ? (
                <p className="review-slot__meta">
                  {t(locale, 'reviewSearchCriteria')}:{' '}
                  {draft.searchCriteriaLabelKeys.join(', ')}
                </p>
              ) : null}
            </details>

            <article className="review-slot">
              <h3>{t(locale, 'reviewDecisionTitle')}</h3>
              <Field
                label={t(locale, 'reviewNoteLabel')}
                hint={t(locale, 'reviewNoteHint')}
              >
                <textarea
                  rows={3}
                  value={reviewNote}
                  disabled={busy || !draftCanReview(draft?.status)}
                  onChange={(event) => setReviewNote(event.target.value)}
                />
              </Field>
              <div className="panel__actions">
                <button
                  type="button"
                  disabled={busy || !draftCanReview(draft?.status)}
                  onClick={() => {
                    void onReview('reject')
                  }}
                >
                  {t(locale, 'draftReject')}
                </button>
                <button
                  type="button"
                  disabled={
                    busy || !draftCanReview(draft?.status) || !canApprove
                  }
                  onClick={() => {
                    void onReview('approve')
                  }}
                >
                  {t(locale, 'draftApprove')}
                </button>
                <button
                  type="button"
                  disabled={busy || !canReflect}
                  onClick={() => {
                    void onReflect()
                  }}
                >
                  {t(locale, 'reflectionReflect')}
                </button>
              </div>
              {!canApprove && auth.principal ? (
                <p className="panel__empty">{t(locale, 'reviewNeedApprover')}</p>
              ) : null}
              {draft && !draftCanReflect(draft.status) ? (
                <p className="review-slot__meta">
                  {t(locale, 'reviewReflectBlocked')}
                </p>
              ) : null}
              {reflection ? (
                <p className="review-slot__meta">
                  {t(locale, 'reflectionStatus', { status: reflection.status })}
                </p>
              ) : null}
            </article>
          </>
        )}
      </div>
    </section>
  )
}
