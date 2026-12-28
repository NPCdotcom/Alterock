import { useEffect, useState } from 'react'
import { Field } from './Field.tsx'
import { t } from './i18n.ts'
import { parseInclude } from './labelDocumentClient.ts'
import type { LabelHome } from './labelMaintenanceClient.ts'
import { useLocale } from './LocaleContext.tsx'
import {
  fetchSourceAccess,
  setSourceAccess,
  type SourceAccess,
} from './sourceAccessClient.ts'

/** Whether AI may read the product's files, and which ones. */
export function ProductSourceAccess({
  home: { tenantId, homeId },
  canApprove,
  onChanged,
}: {
  home: LabelHome
  canApprove: boolean
  onChanged: () => void
}) {
  const locale = useLocale()
  const [data, setData] = useState<SourceAccess | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    void fetchSourceAccess({ tenantId, homeId }).then((result) => {
      if (!current) return
      if (result.ok) setData(result.body)
      // The company home is no product, so it has no files to allow.
      else if (result.status !== 404) setMessage(result.message)
    })
    return () => {
      current = false
    }
  }, [tenantId, homeId])

  if (!data) {
    return message ? <p className="panel__message">{message}</p> : null
  }
  const { access } = data

  return (
    <>
      <h3>{t(locale, 'srcTitle')}</h3>
      <p>{t(locale, 'srcLead')}</p>
      <p>
        <strong>{t(locale, access?.allowed ? 'srcAllowed' : 'srcDenied')}</strong>
        {access?.allowed ? ` ${access.repository} — ${access.paths.join(', ')}` : null}
      </p>
      {access ? (
        <p className="list-row__meta">
          {access.allowed
            ? `${t(locale, 'srcPermissionBy', { permission: access.permission })} `
            : null}
          {t(locale, 'srcSetBy', {
            actor: access.setBy,
            at: new Date(access.setAt).toLocaleString(locale),
          })}
        </p>
      ) : null}
      <div role="status">
        {message ? <p className="panel__message">{message}</p> : null}
      </div>
      {canApprove ? (
        <details>
          <summary>{t(locale, 'srcChange')}</summary>
          <AccessForm
            key={access?.setAt}
            data={data}
            onSave={async (change) => {
              setMessage(null)
              const result = await setSourceAccess({ tenantId, homeId }, change)
              if (result.ok) {
                setData(result.body)
                setMessage(t(locale, 'srcSaved'))
                onChanged()
              } else {
                setMessage(result.message)
              }
            }}
          />
        </details>
      ) : (
        <p>{t(locale, 'srcApproverOnly')}</p>
      )}
    </>
  )
}

function AccessForm({
  data: { issueRepository, access },
  onSave,
}: {
  data: SourceAccess
  onSave: (change: Parameters<typeof setSourceAccess>[1]) => Promise<void>
}) {
  const locale = useLocale()
  const [allowed, setAllowed] = useState(access?.allowed ?? false)
  const [repository, setRepository] = useState(
    access?.repository || (issueRepository ?? ''),
  )
  const [paths, setPaths] = useState(access?.paths.join('\n') ?? '')
  const [permission, setPermission] = useState(access?.permission ?? '')
  const [busy, setBusy] = useState(false)

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        setBusy(true)
        void onSave({
          allowed,
          repository,
          paths: parseInclude(paths),
          permission,
        }).finally(() => setBusy(false))
      }}
    >
      <fieldset className="check-list" disabled={busy}>
        <legend className="field__label">{t(locale, 'srcTitle')}</legend>
        {[false, true].map((value) => (
          <label key={String(value)}>
            <input
              type="radio"
              name="source-access"
              checked={allowed === value}
              onChange={() => setAllowed(value)}
            />{' '}
            {t(locale, value ? 'srcAllowed' : 'srcDenied')}
          </label>
        ))}
      </fieldset>
      {allowed ? (
        <>
          <Field label={t(locale, 'srcRepository')}>
            <input
              required
              maxLength={200}
              pattern="[A-Za-z0-9_.\-]+/[A-Za-z0-9_.\-]+"
              placeholder="owner/repo"
              value={repository}
              disabled={busy}
              onChange={(event) => setRepository(event.target.value)}
            />
          </Field>
          <Field label={t(locale, 'srcPaths')} hint={t(locale, 'srcPathsHint')}>
            <textarea
              required
              rows={5}
              value={paths}
              disabled={busy}
              onChange={(event) => setPaths(event.target.value)}
            />
          </Field>
          <Field
            label={t(locale, 'srcPermission')}
            hint={t(locale, 'srcPermissionHint')}
          >
            <input
              required
              maxLength={200}
              value={permission}
              disabled={busy}
              onChange={(event) => setPermission(event.target.value)}
            />
          </Field>
        </>
      ) : (
        <p className="field__hint">{t(locale, 'srcDeniedHint')}</p>
      )}
      <div className="panel__actions">
        <button type="submit" disabled={busy}>
          {t(locale, 'srcSave')}
        </button>
      </div>
    </form>
  )
}
