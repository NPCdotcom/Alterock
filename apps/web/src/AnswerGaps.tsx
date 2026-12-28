import { useEffect, useState } from 'react'
import { t } from './i18n.ts'
import type { LabelHome } from './labelMaintenanceClient.ts'
import { useLocale } from './LocaleContext.tsx'
import { inquiryHash } from './reviewWorkspaceModel.ts'
import { fetchAnswerGaps, type AnswerGap } from './registeredDocumentClient.ts'

/** Questions the material could not answer: what to write or register next. */
export function AnswerGaps({ home: { tenantId, homeId } }: { home: LabelHome }) {
  const locale = useLocale()
  const [gaps, setGaps] = useState<AnswerGap[] | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    void fetchAnswerGaps({ tenantId, homeId }).then((result) => {
      if (!current) return
      if (result.ok) setGaps(result.body.gaps)
      else setMessage(result.message)
    })
    return () => {
      current = false
    }
  }, [tenantId, homeId])

  return (
    <>
      <h3>{t(locale, 'gapsTitle')}</h3>
      <p>{t(locale, 'gapsLead')}</p>
      {message ? (
        <p className="panel__message" role="status">
          {message}
        </p>
      ) : null}
      {gaps?.length === 0 ? <p>{t(locale, 'gapsEmpty')}</p> : null}
      <ul className="list-plain">
        {gaps?.map((gap) => (
          <li key={gap.inquiryId} className="list-row">
            <a
              className="list-row__title"
              href={inquiryHash(gap.inquiryId)}
            >
              {gap.issueKey} {gap.title}
            </a>
            {gap.missing.map((text, index) => (
              <p key={index} className="list-row__meta">
                {text}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </>
  )
}
