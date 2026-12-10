import { useState } from 'react'
import {
  fetchLatestAnswerReflection,
  postReflectAnswerDraft,
  type AnswerReflectionView,
} from './answerReflectionClient.ts'

export function AnswerReflectionPanel() {
  const [draftId, setDraftId] = useState('')
  const [actor, setActor] = useState('user:local')
  const [reflection, setReflection] = useState<AnswerReflectionView | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const actorValue = actor.trim() || 'user:local'

  async function onReflect() {
    setBusy(true)
    setMessage(null)
    const result = await postReflectAnswerDraft({
      draftId: draftId.trim(),
      actor: actorValue,
    })
    setBusy(false)
    if (!result.ok) {
      setReflection(null)
      setMessage(result.message)
      return
    }
    setReflection(result.body.reflection)
    setMessage(`status=${result.body.status}`)
  }

  async function onLoad() {
    setBusy(true)
    setMessage(null)
    const result = await fetchLatestAnswerReflection(draftId.trim())
    setBusy(false)
    if (!result.ok) {
      setReflection(null)
      setMessage(result.message)
      return
    }
    setReflection(result.body)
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
      <h2 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Answer reflection</h2>
      <p style={{ marginTop: 0, opacity: 0.8 }}>
        Reflect an approved draft to Backlog, or load the latest reflection record.
      </p>
      <div style={{ display: 'grid', gap: '0.75rem', maxWidth: 520 }}>
        <label style={{ display: 'grid', gap: '0.25rem' }}>
          Draft ID
          <input
            value={draftId}
            onChange={(event) => setDraftId(event.target.value)}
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
          <button type="button" disabled={busy || !draftId.trim()} onClick={onReflect}>
            Reflect to Backlog
          </button>
          <button type="button" disabled={busy || !draftId.trim()} onClick={onLoad}>
            Load latest
          </button>
        </div>
      </div>
      {message ? <p style={{ marginTop: '1rem' }}>{message}</p> : null}
      {reflection ? (
        <div style={{ marginTop: '1rem' }}>
          <p>
            {reflection.reflectionId} · {reflection.status} · attempts=
            {reflection.attemptCount}
            {reflection.externalCommentId
              ? ` · comment=${reflection.externalCommentId}`
              : ''}
          </p>
          {reflection.lastError ? (
            <p style={{ color: '#8a1f11' }}>error: {reflection.lastError}</p>
          ) : null}
          <pre
            style={{
              whiteSpace: 'pre-wrap',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: '0.85rem',
              background: 'rgba(0,0,0,0.04)',
              padding: '0.75rem',
            }}
          >
            {reflection.body}
          </pre>
        </div>
      ) : null}
    </section>
  )
}
