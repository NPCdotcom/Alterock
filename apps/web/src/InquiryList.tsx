import { Icon } from './Icon.tsx'
import { t } from './i18n.ts'
import type { OperationsInquiryRow } from './operationsDashboardClient.ts'
import {
  formatWhen,
  inquiryHash,
  prepStepOf,
  stageOfStatus,
} from './reviewWorkspaceModel.ts'
import { StageStamp } from './StageStamp.tsx'
import type { Locale } from './uiPreferences.ts'
import { useInquiryEntry } from './useInquiryEntry.ts'

function Excerpt({
  row,
  locale,
}: {
  row: OperationsInquiryRow
  locale: Locale
}) {
  const { job } = useInquiryEntry(row.inquiryId)
  return (
    <span className="row__excerpt">
      {job
        ? t(locale, job === 'generate' ? 'answerGenerating' : 'prepClassifying')
        : row.answer?.excerpt || t(locale, prepStepOf(row))}
    </span>
  )
}

export function InquiryList({
  rows,
  selectedId,
  companyName,
  locale,
}: {
  rows: OperationsInquiryRow[]
  selectedId: string | null
  companyName: string
  locale: Locale
}) {
  return (
    <ul className="inquiries">
      {rows.map((row) => {
        const stage = stageOfStatus(row.answer?.status)
        return (
          <li key={row.inquiryId} className={`stage-${stage}`}>
            <a
              className="row"
              href={inquiryHash(row.inquiryId)}
              aria-current={row.inquiryId === selectedId ? 'true' : undefined}
            >
              <span className="row__question">
                <strong>{row.title}</strong>
                <small>
                  {[companyName, row.issueKey, formatWhen(row.createdAt, locale)]
                    .filter(Boolean)
                    .join('　')}
                </small>
              </span>
              <span className="row__answer">
                <Excerpt row={row} locale={locale} />
              </span>
              <StageStamp stage={stage} locale={locale} />
              <span className="row__meta">
                {row.attention === 'failed' ? (
                  <span className="row__alert" title={t(locale, 'jobFailed')}>
                    <Icon name="alert" />
                    <span className="sr-only">{t(locale, 'jobFailed')}</span>
                  </span>
                ) : null}
                <span title={t(locale, 'metaEvidence')}>
                  <Icon name="doc" />
                  <span className="sr-only">{t(locale, 'metaEvidence')}</span>
                  {row.answer?.citationCount ?? 0}
                </span>
                <span title={t(locale, 'metaComments')}>
                  <Icon name="chat" />
                  <span className="sr-only">{t(locale, 'metaComments')}</span>
                  {row.commentCount ?? 0}
                </span>
              </span>
            </a>
          </li>
        )
      })}
    </ul>
  )
}
