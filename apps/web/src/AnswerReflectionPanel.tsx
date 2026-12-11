import { useEffect, useState } from 'react'
import { useAuth } from './AuthContext.tsx'
import { Field } from './Field.tsx'
import { t } from './i18n.ts'
import { useLocale } from './LocaleContext.tsx'
import {
  fetchLatestAnswerReflection,
  postReflectAnswerDraft,
  type AnswerReflectionView,
} from './answerReflectionClient.ts'

export function AnswerReflectionPanel() {
  const locale = useLocale()
  const auth = useAuth()
  const [draftId, setDraftId] = useState('')
  const [actor, setActor] = useState('')
  const [reflection, setReflection] = useState<AnswerReflectionView | null>(
    null,
  )
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!auth.suggestedActor) return
    setActor((current) => (current.trim() ? current : auth.suggestedActor!))
  }, [auth.suggestedActor])

  const actorValue = actor.trim() || 'service:alterock-operator'
  const canReflect = auth.canApproveReflect || !auth.principal

  async function onReflect() {
    if (auth.principal && !auth.canApproveReflect) {
      setMessage(t(locale, 'authNeedApprover'))
      return
    }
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
    setMessage(t(locale, 'reflectionStatus', { status: result.body.status }))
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
    <section className="panel">
      <h2 className="panel__title">{t(locale, 'reflectionTitle')}</h2>
      <p className="panel__lead">{t(locale, 'reflectionLead')}</p>
      <div className="panel__grid">
        <Field
          label={t(locale, 'reflectionDraftId')}
          hint={t(locale, 'reflectionDraftHint')}
        >
          <input
            value={draftId}
            onChange={(event) => setDraftId(event.target.value)}
            placeholder={t(locale, 'reflectionUuidPlaceholder')}
          />
        </Field>
        <Field
          label={t(locale, 'reflectionActor')}
          hint={t(locale, 'opsActorHint')}
        >
          <input
            value={actor}
            onChange={(event) => setActor(event.target.value)}
            placeholder={t(locale, 'opsActorPlaceholder')}
          />
        </Field>
        {auth.principal && !auth.canApproveReflect ? (
          <p className="panel__message">{t(locale, 'authNeedApprover')}</p>
        ) : null}
        <div className="panel__actions">
          <button
            type="button"
            disabled={busy || !draftId.trim() || !canReflect}
            onClick={onReflect}
          >
            {t(locale, 'reflectionReflect')}
          </button>
          <button
            type="button"
            disabled={busy || !draftId.trim()}
            onClick={onLoad}
          >
            {t(locale, 'reflectionLoadLatest')}
          </button>
        </div>
      </div>
      {message ? <p className="panel__message">{message}</p> : null}
      {!reflection ? (
        <p className="panel__empty">{t(locale, 'reflectionEmpty')}</p>
      ) : null}
      {reflection ? (
        <div style={{ marginTop: '1rem' }}>
          <p>
            {reflection.reflectionId} · {reflection.status} ·{' '}
            {t(locale, 'reflectionAttempts', {
              count: reflection.attemptCount,
            })}
            {reflection.externalCommentId
              ? ` · ${t(locale, 'reflectionComment', {
                  id: reflection.externalCommentId,
                })}`
              : ''}
          </p>
          {reflection.lastError ? (
            <p style={{ color: '#8a1f11' }}>
              {t(locale, 'reflectionError', { error: reflection.lastError })}
            </p>
          ) : null}
          <pre
            style={{
              whiteSpace: 'pre-wrap',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: '0.85rem',
              background: 'var(--code-bg)',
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
