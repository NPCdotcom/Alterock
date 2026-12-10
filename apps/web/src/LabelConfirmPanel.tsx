import { useState } from 'react'
import {
  fetchInquiryLabels,
  postConfirmLabels,
  type InquiryLabelsView,
} from './labelConfirmClient.ts'

export function LabelConfirmPanel() {
  const [inquiryId, setInquiryId] = useState('')
  const [actor, setActor] = useState('user:local')
  const [view, setView] = useState<InquiryLabelsView | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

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
      actor: actor.trim() || 'user:local',
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setView(result.body.inquiry)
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
      <h2 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Label confirmation</h2>
      <p style={{ marginTop: 0, opacity: 0.8 }}>
        Load a proposed inquiry and confirm its labels.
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
        <div style={{ display: 'flex', gap: '0.75rem' }}>
          <button type="button" disabled={busy || !inquiryId.trim()} onClick={onLoad}>
            Load
          </button>
          <button
            type="button"
            disabled={busy || !view || view.labelConfirmationStatus !== 'proposed'}
            onClick={onConfirm}
          >
            Confirm labels
          </button>
        </div>
      </div>
      {message ? <p style={{ marginTop: '1rem' }}>{message}</p> : null}
      {view ? (
        <div style={{ marginTop: '1rem' }}>
          <p>
            {view.issueKey} · {view.labelConfirmationStatus} · {view.state}
          </p>
          <p style={{ fontWeight: 600 }}>{view.title}</p>
          <ul>
            {view.labels.map((label) => (
              <li key={label.labelId}>
                {label.labelKey} ({label.confidence})
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
