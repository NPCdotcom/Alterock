import { useState } from 'react'
import { Icon } from './Icon.tsx'
import { t } from './i18n.ts'
import type { InquiryLabelsView } from './labelConfirmClient.ts'
import type { Locale } from './uiPreferences.ts'

/** The person drops wrong labels, adds missing ones, then confirms. Evidence search depends on it. */
export function LabelStep({
  inquiry,
  working,
  busy,
  locale,
  onConfirm,
  onReclassify,
}: {
  inquiry: InquiryLabelsView
  /** Labels are being chosen again right now. */
  working: boolean
  busy: boolean
  locale: Locale
  onConfirm: (labels: InquiryLabelsView['labels']) => void
  onReclassify: () => void
}) {
  const [dropped, setDropped] = useState<ReadonlySet<string>>(new Set())
  const [added, setAdded] = useState<InquiryLabelsView['labels']>([])
  const choices = [...inquiry.labels, ...added]
  const kept = choices.filter((label) => !dropped.has(label.labelId))
  const others = (inquiry.otherLabels ?? []).filter(
    (label) => !added.some(({ labelId }) => labelId === label.labelId),
  )
  const pending = working || inquiry.classificationStatus === 'pending'

  function toggle(labelId: string) {
    const next = new Set(dropped)
    if (!next.delete(labelId)) {
      next.add(labelId)
    }
    setDropped(next)
  }

  function add(labelId: string) {
    const label = others.find((other) => other.labelId === labelId)
    if (label) {
      setAdded([...added, { ...label, confidence: 1 }])
    }
  }

  return (
    <section className="label-step">
      <h3>
        <Icon name="tag" />
        {t(locale, 'labelsTitle')}
      </h3>
      <p className="quiet">
        {pending
          ? t(locale, 'prepClassifying')
          : inquiry.labels.length === 0
            ? t(locale, 'labelsNone')
            : t(locale, 'labelsHelp')}
      </p>
      <div className="label-step__choices">
        {choices.map((label) => (
          <button
            key={label.labelId}
            type="button"
            className="label-choice"
            aria-pressed={!dropped.has(label.labelId)}
            aria-label={t(locale, 'labelsKeep', { label: label.displayName })}
            onClick={() => toggle(label.labelId)}
          >
            <Icon name={dropped.has(label.labelId) ? 'x' : 'check'} />
            {label.displayName}
          </button>
        ))}
        {!pending && others.length > 0 ? (
          <select
            className="label-add"
            aria-label={t(locale, 'labelsAddOne')}
            value=""
            disabled={busy}
            onChange={(event) => add(event.target.value)}
          >
            <option value="">{t(locale, 'labelsAddOne')}</option>
            {others.map((label) => (
              <option key={label.labelId} value={label.labelId}>
                {label.displayName}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      <div className="label-step__actions">
        <button
          type="button"
          className="button button--primary"
          disabled={
            busy ||
            kept.length === 0 ||
            inquiry.labelConfirmationStatus !== 'proposed'
          }
          onClick={() => onConfirm(kept)}
        >
          {t(locale, 'labelConfirm')}
        </button>
        <button
          type="button"
          className="button button--plain"
          disabled={busy}
          onClick={onReclassify}
        >
          {t(locale, 'labelsRetry')}
        </button>
      </div>
    </section>
  )
}
