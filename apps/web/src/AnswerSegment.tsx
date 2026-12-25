import { useState } from 'react'
import type { AnswerDraftSegment } from './answerDraftClient.ts'
import { t } from './i18n.ts'
import type { Locale } from './uiPreferences.ts'

export type EvidenceHover = {
  hot: string | null
  setHot: (documentId: string | null) => void
}

/** Reads like prose with evidence numbers; turns into a text box when clicked. */
export function AnswerSegment({
  segment,
  text,
  numbers,
  editable,
  hover,
  locale,
  onChange,
}: {
  segment: AnswerDraftSegment
  text: string
  numbers: Map<string, number>
  editable: boolean
  hover: EvidenceHover
  locale: Locale
  onChange: (text: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const cited = segment.citationDocumentIds
  const hot = hover.hot !== null && cited.includes(hover.hot)

  if (editing && editable) {
    return (
      <div className="grow" data-value={text}>
        <textarea
          autoFocus
          rows={1}
          value={text}
          aria-label={t(locale, 'answerEdit')}
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => setEditing(false)}
        />
      </div>
    )
  }

  const content = (
    <>
      {segment.kind === 'missing' ? (
        <span className="kind kind--missing">{t(locale, 'kindMissing')}</span>
      ) : null}
      {segment.kind === 'inference' ? (
        <span className="kind">{t(locale, 'kindInference')}</span>
      ) : null}
      <span className={cited.length > 0 ? 'cited' : undefined}>{text}</span>
      {[...new Set(cited)].map((documentId) => (
        <span
          key={documentId}
          className="num"
          onMouseEnter={() => hover.setHot(documentId)}
          onMouseLeave={() => hover.setHot(null)}
        >
          {numbers.get(documentId)}
        </span>
      ))}
    </>
  )
  const className = `segment segment--${segment.kind}${hot ? ' is-hot' : ''}`
  return editable ? (
    <button
      type="button"
      className={className}
      title={t(locale, 'answerEdit')}
      onClick={() => setEditing(true)}
    >
      {content}
    </button>
  ) : (
    <p className={className}>{content}</p>
  )
}
