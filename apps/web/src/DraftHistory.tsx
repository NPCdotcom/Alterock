import { useEffect, useState } from 'react'
import { fetchDraftHistory, type DraftHistoryRecord } from './answerDraftClient.ts'
import { t } from './i18n.ts'
import { actorName, formatWhen } from './reviewWorkspaceModel.ts'
import { reasonLabel } from './reviewReason.ts'
import type { Locale } from './uiPreferences.ts'

const KIND_LABELS = {
  generated: 'historyGenerated',
  replaced: 'historyReplaced',
  reopened: 'historyReopened',
} as const

/** Earlier versions of the answer. Read only when opened. */
export function DraftHistory({
  inquiryId,
  version,
  locale,
}: {
  inquiryId: string
  /** Changes when the answer changes, so an open list is read again. */
  version: string
  locale: Locale
}) {
  const [open, setOpen] = useState(false)
  const [records, setRecords] = useState<DraftHistoryRecord[] | 'failed'>()

  useEffect(() => {
    if (!open) return
    let current = true
    fetchDraftHistory(inquiryId)
      .then((result) => {
        if (current) setRecords(result.ok ? result.body.records : 'failed')
      })
      .catch(() => {
        if (current) setRecords('failed')
      })
    return () => {
      current = false
    }
  }, [open, inquiryId, version])

  return (
    <details
      className="history"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{t(locale, 'historyTitle')}</summary>
      {records === undefined ? (
        <p className="quiet">{t(locale, 'detailLoading')}</p>
      ) : records === 'failed' ? (
        <p className="quiet" role="alert">
          {t(locale, 'historyFailed')}
        </p>
      ) : records.length === 0 ? (
        <p className="quiet">{t(locale, 'historyNone')}</p>
      ) : (
        <ol>
          {[...records].reverse().map(({ recordId, kind, actor, recordedAt, draft }) => (
            <li key={recordId}>
              <p className="history__what">
                <b>
                  {t(
                    locale,
                    kind === 'decided'
                      ? draft.status === 'approved'
                        ? 'historyApproved'
                        : 'historyDeclined'
                      : kind === 'generated' && draft.composerMode === 'mock'
                        ? 'historyWithoutAi'
                        : KIND_LABELS[kind],
                  )}
                </b>
                {draft.decisionReason && kind === 'decided' ? (
                  <span>{t(locale, reasonLabel(draft.decisionReason))}</span>
                ) : null}
                <span className="quiet">
                  {actorName(actor)}{' '}
                  <time dateTime={recordedAt}>{formatWhen(recordedAt, locale)}</time>
                </span>
              </p>
              {draft.segments.map((segment) => (
                <p key={segment.segmentId} className="history__text">
                  {segment.text}
                </p>
              ))}
            </li>
          ))}
        </ol>
      )}
    </details>
  )
}
