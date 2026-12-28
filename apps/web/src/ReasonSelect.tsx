import { t } from './i18n.ts'
import { REVIEW_REASONS, type ReviewReason } from './reviewReason.ts'
import type { Locale } from './uiPreferences.ts'

export function ReasonSelect({
  value,
  locale,
  onChange,
}: {
  value: ReviewReason | undefined
  locale: Locale
  onChange: (reason: ReviewReason | undefined) => void
}) {
  return (
    <select
      className="reason-select"
      value={value ?? ''}
      aria-label={t(locale, 'reasonField')}
      onChange={(event) =>
        onChange((event.target.value || undefined) as ReviewReason | undefined)
      }
    >
      <option value="">{t(locale, 'reasonNone')}</option>
      {REVIEW_REASONS.map((item) => (
        <option key={item.value} value={item.value}>
          {t(locale, item.label)}
        </option>
      ))}
    </select>
  )
}
