import { useCallback, useEffect, useState } from 'react'
import { Field } from './Field.tsx'
import { t, type MessageKey } from './i18n.ts'
import type { LabelHome } from './labelMaintenanceClient.ts'
import { useLocale } from './LocaleContext.tsx'
import {
  deleteRegisteredDocument,
  fetchRegisteredDocuments,
  registerReference,
  type RegisteredDocument,
} from './registeredDocumentClient.ts'
import { safeHttpUrl } from './reviewWorkspaceModel.ts'
import { sourceTypeName } from './sourceName.ts'

const REFUSALS = new Map<string, MessageKey>([
  ['invalid_url', 'regUrlInvalid'],
  ['host_not_listed', 'regUrlHost'],
  ['not_product_file', 'regUrlFile'],
  ['not_allowed', 'regUrlNotAllowed'],
  ['unreadable', 'regUrlUnreadable'],
])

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
  const [url, setUrl] = useState('')

  const load = useCallback(async () => {
    const result = await fetchRegisteredDocuments({ tenantId, homeId })
    if (result.ok) setDocuments(result.body.documents)
    else setMessage(result.message)
  }, [tenantId, homeId])

  useEffect(() => {
    void load()
  }, [load])

  async function onRegister(address: string) {
    setBusy(true)
    setMessage(null)
    const result = await registerReference({ tenantId, homeId }, address)
    if (result.ok) {
      setDocuments(result.body.documents)
      setMessage(t(locale, 'regUrlDone'))
    } else {
      const refusal = REFUSALS.get(result.message)
      setMessage(refusal ? t(locale, refusal) : result.message)
    }
    setBusy(false)
    return result.ok
  }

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
      {canApprove ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void onRegister(url).then((ok) => {
              if (ok) setUrl('')
            })
          }}
        >
          <Field label={t(locale, 'regUrl')} hint={t(locale, 'regUrlHint')}>
            <input
              type="url"
              required
              maxLength={2000}
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
          </Field>
          <div className="panel__actions">
            <button type="submit" disabled={busy || !url.trim()}>
              {t(locale, busy ? 'regUrlBusy' : 'regUrlAdd')}
            </button>
          </div>
        </form>
      ) : null}
      {documents?.length === 0 ? <p>{t(locale, 'regEmpty')}</p> : null}
      <ul className="list-plain">
        {documents?.map((document) => (
          <li key={document.documentId} className="list-row">
            <details>
              <summary className="list-row__title">{document.title}</summary>
              {safeHttpUrl(document.url) ? (
                <p>
                  <a href={document.url} target="_blank" rel="noreferrer">
                    {document.url}
                  </a>
                </p>
              ) : null}
              <p className="published-body">{document.body}</p>
              {canApprove ? (
                <div className="panel__actions">
                  {document.url && document.labels.length === 0 ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onRegister(document.url!)}
                    >
                      {t(locale, 'regUrlRefresh')}
                    </button>
                  ) : null}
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
            {document.usable ? null : (
              <p className="field__hint">{t(locale, 'regUnusable')}</p>
            )}
            <p className="list-row__meta">
              {t(locale, 'regMeta', {
                source: sourceTypeName(locale, document.sourceType),
                labels: document.labels.join(', ') || t(locale, 'regAnyLabel'),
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
