import { useState } from 'react'
import {
  fetchLatestAnswerDraft,
  patchEditAnswerDraft,
  postGenerateAnswerDraft,
  postReviewAnswerDraft,
  postSubmitAnswerDraft,
  type AnswerDraftView,
} from './answerDraftClient.ts'

export function AnswerDraftPanel() {
  const [inquiryId, setInquiryId] = useState('')
  const [actor, setActor] = useState('user:local')
  const [titleEdit, setTitleEdit] = useState('')
  const [draft, setDraft] = useState<AnswerDraftView | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const actorValue = actor.trim() || 'user:local'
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
    setMessage(`status=${result.body.status}`)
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
    setMessage(`status=${result.body.status}`)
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
    setMessage(`status=${result.body.status}`)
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
    setMessage(`status=${result.body.status}`)
  }

  return (
    <section
      style={{
        marginTop: '3rem',
        textAlign: 'left',
        borderTop: '1px solid rgba(0,0,0,0.12)',
        paddingTop: '1.5rem',
      }}
    >
      <h2 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Answer draft</h2>
      <p style={{ marginTop: 0, opacity: 0.8 }}>
        Generate a draft from confirmed labels, then submit and approve or reject.
      </p>
      <div style={{ display: 'grid', gap: '0.75rem', maxWidth: 520 }}>
        <label style={{ display: 'grid', gap: '0.25rem' }}>
          Inquiry ID
          <input
            value={inquiryId}
            onChange={(event) => setInquiryId(event.target.value)}
            placeholder="uuid"
            style={{ padding: '0.5rem', font: 'inherit' }}
          />
        </label>
        <label style={{ display: 'grid', gap: '0.25rem' }}>
          Actor
          <input
            value={actor}
            onChange={(event) => setActor(event.target.value)}
            style={{ padding: '0.5rem', font: 'inherit' }}
          />
        </label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
          <button type="button" disabled={busy || !inquiryId.trim()} onClick={onGenerate}>
            Generate
          </button>
          <button type="button" disabled={busy || !inquiryId.trim()} onClick={onLoad}>
            Load latest
          </button>
          <button type="button" disabled={busy || !draft || !canSubmit} onClick={onSubmit}>
            Submit for review
          </button>
          <button
            type="button"
            disabled={busy || !draft || !canReview}
            onClick={() => onReview('approve')}
          >
            Approve
          </button>
          <button
            type="button"
            disabled={busy || !draft || !canReview}
            onClick={() => onReview('reject')}
          >
            Reject
          </button>
        </div>
        {draft ? (
          <label style={{ display: 'grid', gap: '0.25rem' }}>
            Title
            <input
              value={titleEdit}
              disabled={!editable || busy}
              onChange={(event) => setTitleEdit(event.target.value)}
              style={{ padding: '0.5rem', font: 'inherit' }}
            />
          </label>
        ) : null}
        {draft && editable ? (
          <button
            type="button"
            disabled={busy || !titleEdit.trim() || titleEdit.trim() === draft.title}
            onClick={onSaveTitle}
            style={{ justifySelf: 'start' }}
          >
            Save title
          </button>
        ) : null}
      </div>
      {message ? <p style={{ marginTop: '1rem' }}>{message}</p> : null}
      {draft ? (
        <div style={{ marginTop: '1rem' }}>
          <p>
            {draft.draftId} · {draft.status}
            {draft.decidedBy ? ` · decidedBy=${draft.decidedBy}` : ''}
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
