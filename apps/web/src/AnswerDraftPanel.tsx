import { useEffect, useState } from 'react'
import {
  DEFAULT_SERVICE_OPERATOR_ACTOR,
  explicitActorOrUndefined,
} from './actorDefaults.ts'
import { useAuth } from './AuthContext.tsx'
import { Field } from './Field.tsx'
import { t } from './i18n.ts'
import { useLocale } from './LocaleContext.tsx'
import {
  fetchLatestAnswerDraft,
  patchEditAnswerDraft,
  postGenerateAnswerDraft,
  postReviewAnswerDraft,
  postSubmitAnswerDraft,
  type AnswerDraftView,
} from './answerDraftClient.ts'

export function AnswerDraftPanel() {
  const locale = useLocale()
  const auth = useAuth()
  const [inquiryId, setInquiryId] = useState('')
  const [actor, setActor] = useState('')
  const [titleEdit, setTitleEdit] = useState('')
  const [draft, setDraft] = useState<AnswerDraftView | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!auth.suggestedActor) return
    setActor((current) => (current.trim() ? current : auth.suggestedActor!))
  }, [auth.suggestedActor])

  const actorValue =
    explicitActorOrUndefined(actor) ?? DEFAULT_SERVICE_OPERATOR_ACTOR
  const editable = draft?.status === 'draft' || draft?.status === 'rejected'
  const canSubmit = draft?.status === 'draft' || draft?.status === 'rejected'
  const canReview = draft?.status === 'in_review'

  async function onGenerate() {
    setBusy(true)
    setMessage(null)
    const result = await postGenerateAnswerDraft({
      inquiryId: inquiryId.trim(),
      actor: actorValue,
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setDraft(result.body.draft)
    setTitleEdit(result.body.draft.title)
    setMessage(t(locale, 'draftStatus', { status: result.body.status }))
  }

  async function onLoad() {
    setBusy(true)
    setMessage(null)
    const result = await fetchLatestAnswerDraft(inquiryId.trim())
    setBusy(false)
    if (!result.ok) {
      setDraft(null)
      setMessage(result.message)
      return
    }
    setDraft(result.body)
    setTitleEdit(result.body.title)
  }

  async function onSaveTitle() {
    if (!draft || !titleEdit.trim()) {
      return
    }
    setBusy(true)
    setMessage(null)
    const result = await patchEditAnswerDraft({
      draftId: draft.draftId,
      actor: actorValue,
      title: titleEdit.trim(),
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setDraft(result.body.draft)
    setTitleEdit(result.body.draft.title)
    setMessage(t(locale, 'draftStatus', { status: result.body.status }))
  }

  async function onSubmit() {
    if (!draft) {
      return
    }
    setBusy(true)
    setMessage(null)
    const result = await postSubmitAnswerDraft({
      draftId: draft.draftId,
      actor: actorValue,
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
    setBusy(true)
    setMessage(null)
    const result = await postReviewAnswerDraft({
      draftId: draft.draftId,
      actor: actorValue,
      decision,
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setDraft(result.body.draft)
    setMessage(
      result.body.knowledge?.status === 'failed'
        ? t(locale, 'draftKnowledgeFailed', {
            reason: result.body.knowledge.message ?? '',
          })
        : t(locale, 'draftStatus', { status: result.body.status }),
    )
  }

  return (
    <section className="panel">
      <h2 className="panel__title">{t(locale, 'draftTitle')}</h2>
      <p className="panel__lead">{t(locale, 'draftLead')}</p>
      <div className="panel__grid">
        <Field
          label={t(locale, 'draftInquiryId')}
          hint={t(locale, 'draftInquiryHint')}
        >
          <input
            value={inquiryId}
            onChange={(event) => setInquiryId(event.target.value)}
            placeholder={t(locale, 'draftUuidPlaceholder')}
          />
        </Field>
        <Field label={t(locale, 'draftActor')} hint={t(locale, 'opsActorHint')}>
          <input
            value={actor}
            onChange={(event) => setActor(event.target.value)}
            placeholder={t(locale, 'opsActorPlaceholder')}
          />
        </Field>
        <div className="panel__actions">
          <button
            type="button"
            disabled={busy || !inquiryId.trim()}
            onClick={onGenerate}
          >
            {t(locale, 'draftGenerate')}
          </button>
          <button
            type="button"
            disabled={busy || !inquiryId.trim()}
            onClick={onLoad}
          >
            {t(locale, 'draftLoadLatest')}
          </button>
          <button
            type="button"
            disabled={busy || !draft || !canSubmit}
            onClick={onSubmit}
          >
            {t(locale, 'draftSubmit')}
          </button>
          <button
            type="button"
            disabled={busy || !draft || !canReview}
            onClick={() => onReview('approve')}
          >
            {t(locale, 'draftApprove')}
          </button>
          <button
            type="button"
            disabled={busy || !draft || !canReview}
            onClick={() => onReview('reject')}
          >
            {t(locale, 'draftReject')}
          </button>
        </div>
        {draft ? (
          <Field
            label={t(locale, 'draftTitleField')}
            hint={t(locale, 'draftTitleHint')}
          >
            <input
              value={titleEdit}
              disabled={!editable || busy}
              onChange={(event) => setTitleEdit(event.target.value)}
            />
          </Field>
        ) : null}
        {draft && editable ? (
          <button
            type="button"
            disabled={
              busy || !titleEdit.trim() || titleEdit.trim() === draft.title
            }
            onClick={onSaveTitle}
            style={{ justifySelf: 'start' }}
          >
            {t(locale, 'draftSaveTitle')}
          </button>
        ) : null}
      </div>
      {message ? <p className="panel__message">{message}</p> : null}
      {!draft ? <p className="panel__empty">{t(locale, 'draftEmpty')}</p> : null}
      {draft ? (
        <div style={{ marginTop: '1rem' }}>
          <p>
            draftId: {draft.draftId} · {draft.status}
            {draft.decidedBy
              ? ` · ${t(locale, 'draftDecidedBy', { actor: draft.decidedBy })}`
              : ''}
          </p>
          <p style={{ fontWeight: 600 }}>{draft.title}</p>
          <ul>
            {draft.segments.map((segment) => (
              <li key={segment.segmentId}>
                <strong>{segment.kind}</strong>: {segment.text}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
