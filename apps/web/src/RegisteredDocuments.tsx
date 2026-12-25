import { useCallback, useEffect, useState } from 'react'
import { t, type MessageKey } from './i18n.ts'
import type { LabelHome } from './labelMaintenanceClient.ts'
import { useLocale } from './LocaleContext.tsx'
import {
  deleteRegisteredDocument,
  fetchRegisteredDocuments,
  type RegisteredDocument,
} from './registeredDocumentClient.ts'

const SOURCE: Record<RegisteredDocument['sourceType'], MessageKey> = {
  manual: 'regSourceManual',
  backlog: 'regSourceAnswer',
  github: 'regSourceGithub',
  wiki: 'regSourceWiki',
}

/** Documents that are evidence for answers but were not drafted per label. */
export function RegisteredDocuments({
  home: { tenantId, homeId },
  canApprove,
}: {
  home: LabelHome
  canApprove: boolean
}) {
  const locale = useLocale()
  const [documents, setDocuments] = useState<RegisteredDocument[] | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const result = await fetchRegisteredDocuments({ tenantId, homeId })
    if (result.ok) setDocuments(result.body.documents)
    else setMessage(result.message)
  }, [tenantId, homeId])

  useEffect(() => {
    void load()
  }, [load])

  async function onDelete(document: RegisteredDocument) {
    if (!window.confirm(t(locale, 'regDeleteAsk', { title: document.title }))) return
    setBusy(true)
    setMessage(null)
    const result = await deleteRegisteredDocument(document)
    if (result.ok) {
      setDocuments(result.body.documents)
      setMessage(t(locale, 'regDeleted', { title: document.title }))
    } else if (result.status === 404 || result.status === 409) {
      await load()
      setMessage(t(locale, 'docsStale'))
    } else {
      setMessage(result.message)
    }
    setBusy(false)
  }

  return (
    <>
      <h3>{t(locale, 'regTitle')}</h3>
      <p>{t(locale, 'regLead')}</p>
      <div role="status">
        {message ? <p className="panel__message">{message}</p> : null}
      </div>
      {documents?.length === 0 ? <p>{t(locale, 'regEmpty')}</p> : null}
      <ul className="list-plain">
        {documents?.map((document) => (
          <li key={document.documentId} className="list-row">
            <details>
              <summary className="list-row__title">{document.title}</summary>
              <p className="published-body">{document.body}</p>
              {canApprove ? (
                <div className="panel__actions">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onDelete(document)}
                  >
                    {t(locale, 'regDelete')}
                  </button>
                </div>
              ) : null}
            </details>
            <p className="list-row__meta">
              {t(locale, 'regMeta', {
                source: t(locale, SOURCE[document.sourceType]),
                labels: document.labels.join(', '),
                at: new Date(document.updatedAt).toLocaleString(locale),
              })}
            </p>
          </li>
        ))}
      </ul>
      {canApprove ? null : <p>{t(locale, 'regApproverOnly')}</p>}
    </>
  )
}
