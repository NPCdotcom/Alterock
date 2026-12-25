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
  fetchInquiryLabels,
  postConfirmLabels,
  type InquiryLabelsView,
} from './labelConfirmClient.ts'

export function LabelConfirmPanel() {
  const locale = useLocale()
  const auth = useAuth()
  const [inquiryId, setInquiryId] = useState('')
  const [actor, setActor] = useState('')
  const [view, setView] = useState<InquiryLabelsView | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!auth.suggestedActor) return
    setActor((current) => (current.trim() ? current : auth.suggestedActor!))
  }, [auth.suggestedActor])

  async function onLoad() {
    setBusy(true)
    setMessage(null)
    const result = await fetchInquiryLabels(inquiryId.trim())
    setBusy(false)
    if (!result.ok) {
      setView(null)
      setMessage(result.message)
      return
    }
    setView(result.body)
  }

  async function onConfirm() {
    if (!view) {
      return
    }
    setBusy(true)
    setMessage(null)
    const result = await postConfirmLabels({
      inquiryId: view.inquiryId,
      actor:
        explicitActorOrUndefined(actor) ?? DEFAULT_SERVICE_OPERATOR_ACTOR,
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setView(result.body.inquiry)
    setMessage(t(locale, 'labelStatus', { status: result.body.status }))
  }

  return (
    <section className="panel">
      <h2 className="panel__title">{t(locale, 'labelTitle')}</h2>
      <p className="panel__lead">{t(locale, 'labelLead')}</p>
      <div className="panel__grid">
        <Field
          label={t(locale, 'labelInquiryId')}
          hint={t(locale, 'labelInquiryHint')}
        >
          <input
            value={inquiryId}
            onChange={(event) => setInquiryId(event.target.value)}
            placeholder={t(locale, 'labelUuidPlaceholder')}
          />
        </Field>
        <Field label={t(locale, 'labelActor')} hint={t(locale, 'opsActorHint')}>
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
            onClick={onLoad}
          >
            {t(locale, 'labelLoad')}
          </button>
          <button
            type="button"
            disabled={
              busy || !view || view.labelConfirmationStatus !== 'proposed'
            }
            onClick={onConfirm}
          >
            {t(locale, 'labelConfirm')}
          </button>
        </div>
      </div>
      {message ? <p className="panel__message">{message}</p> : null}
      {!view ? <p className="panel__empty">{t(locale, 'labelEmpty')}</p> : null}
      {view ? (
        <div style={{ marginTop: '1rem' }}>
          <p>
            {view.issueKey} · {view.labelConfirmationStatus} · {view.state}
          </p>
          <p style={{ fontWeight: 600 }}>{view.title}</p>
          <ul>
            {view.labels.map((label) => (
              <li key={label.labelId}>
                {label.displayName} ({label.confidence})
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
