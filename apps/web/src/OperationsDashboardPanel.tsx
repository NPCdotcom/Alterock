import { useState } from 'react'
import {
  fetchOperationsInquiries,
  postCancelPoisonJob,
  postRetryPoisonJob,
  type OperationsInquiryRow,
} from './operationsDashboardClient.ts'

export function OperationsDashboardPanel() {
  const [productId, setProductId] = useState('')
  const [focusAttention, setFocusAttention] = useState(true)
  const [actor, setActor] = useState('user:ops')
  const [rows, setRows] = useState<OperationsInquiryRow[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onLoad() {
    setBusy(true)
    setMessage(null)
    const result = await fetchOperationsInquiries({
      productId: productId.trim() || undefined,
      focus: focusAttention ? 'attention' : 'all',
    })
    setBusy(false)
    if (!result.ok) {
      setRows([])
      setMessage(result.message)
      return
    }
    setRows(result.body.rows)
    setMessage(`rows=${result.body.rows.length} focus=${result.body.focus}`)
  }

  async function onRetry(jobId: string) {
    setBusy(true)
    setMessage(null)
    const result = await postRetryPoisonJob({
      jobId,
      actor: actor.trim() || 'user:ops',
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setMessage(`retried job=${result.body.job.jobId} state=${result.body.job.state}`)
    await onLoad()
  }

  async function onCancel(jobId: string) {
    setBusy(true)
    setMessage(null)
    const result = await postCancelPoisonJob({
      jobId,
      actor: actor.trim() || 'user:ops',
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setMessage(`cancelled job=${result.body.job.jobId} state=${result.body.job.state}`)
    await onLoad()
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
      <h2 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>
        Operations dashboard
      </h2>
      <p style={{ marginTop: 0, opacity: 0.8 }}>
        Company-shared inquiry list with product filter, attention focus, and poison retry.
      </p>
      <div style={{ display: 'grid', gap: '0.75rem', maxWidth: 640 }}>
        <label style={{ display: 'grid', gap: '0.25rem' }}>
          Product ID (optional)
          <input
            value={productId}
            onChange={(event) => setProductId(event.target.value)}
            placeholder="prod-a"
            style={{ padding: '0.5rem', font: 'inherit' }}
          />
        </label>
        <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <input
            type="checkbox"
            checked={focusAttention}
            onChange={(event) => setFocusAttention(event.target.checked)}
          />
          Attention only (stuck / failed)
        </label>
        <label style={{ display: 'grid', gap: '0.25rem' }}>
          Actor
          <input
            value={actor}
            onChange={(event) => setActor(event.target.value)}
            style={{ padding: '0.5rem', font: 'inherit' }}
          />
        </label>
        <button type="button" disabled={busy} onClick={onLoad}>
          Load
        </button>
      </div>
      {message ? <p style={{ marginTop: '1rem' }}>{message}</p> : null}
      <ul style={{ listStyle: 'none', padding: 0, marginTop: '1.25rem' }}>
        {rows.map((row) => (
          <li
            key={row.inquiryId}
            style={{
              borderTop: '1px solid rgba(0,0,0,0.08)',
              padding: '0.75rem 0',
            }}
          >
            <div style={{ fontWeight: 600 }}>
              {row.issueKey} · {row.attention}
            </div>
            <div style={{ opacity: 0.8 }}>{row.title}</div>
            <div style={{ fontSize: '0.9rem', opacity: 0.75 }}>
              state={row.state} · products={row.productIds.join(',') || '(none)'}
            </div>
            <ul style={{ margin: '0.5rem 0 0', paddingLeft: '1.1rem' }}>
              {row.jobs.map((job) => (
                <li key={job.jobId} style={{ marginBottom: '0.35rem' }}>
                  {job.type} · {job.state}
                  {job.state === 'poison' ? (
                    <>
                      {' '}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onRetry(job.jobId)}
                      >
                        Retry
                      </button>{' '}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onCancel(job.jobId)}
                      >
                        Cancel
                      </button>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  )
}
