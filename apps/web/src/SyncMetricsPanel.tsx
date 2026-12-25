import { useEffect, useState } from 'react'
import { t, type MessageKey } from './i18n.ts'
import { summarizeMetrics, type MetricKind } from './syncMetrics.ts'
import type { Locale } from './uiPreferences.ts'

const LABEL: Record<MetricKind, MessageKey> = {
  react: 'metricReact',
  commit: 'metricCommit',
  spread: 'metricSpread',
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(ms < 1000 ? 2 : 1)} s`

export function SyncMetricsPanel({ locale }: { locale: Locale }) {
  const [rows, setRows] = useState(summarizeMetrics)
  useEffect(() => {
    const timer = setInterval(() => setRows(summarizeMetrics()), 2000)
    return () => clearInterval(timer)
  }, [])
  return (
    <section className="metrics">
      <h2>{t(locale, 'metricsTitle')}</h2>
      <p className="quiet">{t(locale, 'metricsLead')}</p>
      <table>
        <thead>
          <tr>
            <th>{t(locale, 'metricName')}</th>
            <th>{t(locale, 'metricTarget')}</th>
            <th>{t(locale, 'metricMedian')}</th>
            <th>{t(locale, 'metricP95')}</th>
            <th>{t(locale, 'metricCount')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.kind}>
              <th>{t(locale, LABEL[row.kind])}</th>
              <td>{seconds(row.targetMs)}</td>
              <td>{row.count ? seconds(row.medianMs) : '—'}</td>
              <td className={row.p95Ms > row.targetMs ? 'is-over' : undefined}>
                {row.count ? seconds(row.p95Ms) : '—'}
              </td>
              <td>{row.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
