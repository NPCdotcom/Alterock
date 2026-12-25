import type { EvidenceHover } from './AnswerSegment.tsx'
import { Icon } from './Icon.tsx'
import { t } from './i18n.ts'
import type { KnowledgeSearchHit } from './knowledgeSearchClient.ts'
import { safeHttpUrl, splitEvidence } from './reviewWorkspaceModel.ts'
import { sourceTypeName } from './sourceName.ts'
import type { Locale } from './uiPreferences.ts'

function EvidenceCard({
  hit,
  number,
  past,
  hover,
  locale,
}: {
  hit: KnowledgeSearchHit
  number: number | undefined
  past: boolean
  hover: EvidenceHover
  locale: Locale
}) {
  const { source, title, excerpt } = hit.citation
  const url = safeHttpUrl(source.url)
  const sourceName =
    source.type !== 'generated' && source.title && source.title !== title
      ? source.title
      : sourceTypeName(locale, source.type)
  return (
    <details
      className={`evidence${past ? ' evidence--past' : ''}${
        hover.hot === hit.documentId ? ' is-hot' : ''
      }`}
      open={number !== undefined}
      onMouseEnter={() => hover.setHot(hit.documentId)}
      onMouseLeave={() => hover.setHot(null)}
    >
      <summary>
        {number !== undefined ? <span className="num">{number}</span> : null}
        <span className="evidence__title">{title}</span>
        {past ? (
          <span className="evidence__was">
            <Icon name="ok" />
            {t(locale, 'stageOk')}
          </span>
        ) : null}
        <Icon name="chev" />
      </summary>
      <blockquote>{excerpt}</blockquote>
      <p className="evidence__source">
        {url ? (
          <a href={url} target="_blank" rel="noreferrer">
            {sourceName}
          </a>
        ) : (
          sourceName
        )}
        {number === undefined ? `　${t(locale, 'evidenceNotCited')}` : ''}
      </p>
    </details>
  )
}

export function EvidencePanel({
  hits,
  numbers,
  labelsConfirmed,
  hover,
  locale,
}: {
  /** Undefined while the search is still running. */
  hits: KnowledgeSearchHit[] | undefined
  numbers: Map<string, number>
  labelsConfirmed: boolean
  hover: EvidenceHover
  locale: Locale
}) {
  const { documents, past, missingNumbers } = splitEvidence(
    hits ?? [],
    numbers,
  )
  const group = (items: KnowledgeSearchHit[], isPast: boolean) =>
    items.length === 0 ? (
      <p className="quiet">
        {t(
          locale,
          !labelsConfirmed
            ? 'evidenceNeedLabels'
            : hits
              ? 'evidenceNone'
              : 'evidenceLoading',
        )}
      </p>
    ) : (
      items.map((hit) => (
        <EvidenceCard
          key={hit.documentId}
          hit={hit}
          number={numbers.get(hit.documentId)}
          past={isPast}
          hover={hover}
          locale={locale}
        />
      ))
    )
  return (
    <aside className="evidence-panel">
      <h3>
        <Icon name="doc" />
        {t(locale, 'docsTitle')}
      </h3>
      {group(documents, false)}
      <h3>
        <Icon name="chat" />
        {t(locale, 'pastTitle')}
      </h3>
      {group(past, true)}
      {labelsConfirmed && hits && missingNumbers.length > 0 ? (
        <p className="quiet">
          {t(locale, 'evidenceGone', { numbers: missingNumbers.join(', ') })}
        </p>
      ) : null}
    </aside>
  )
}
