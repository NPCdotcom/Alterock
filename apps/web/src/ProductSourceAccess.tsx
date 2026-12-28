import { useCallback, useEffect, useState } from 'react'
import { Field } from './Field.tsx'
import { t, type MessageKey } from './i18n.ts'
import { parseInclude } from './labelDocumentClient.ts'
import type { LabelHome } from './labelMaintenanceClient.ts'
import { useLocale } from './LocaleContext.tsx'
import {
  deleteWithdrawnText,
  fetchSourceAccess,
  setSourceAccess,
  type SourceAccess,
  type WithdrawnText,
} from './sourceAccessClient.ts'

/** Whether AI may read the product's files, and which ones. */
export function ProductSourceAccess({
  home: { tenantId, homeId },
  canApprove,
  refresh,
  onChanged,
}: {
  home: LabelHome
  canApprove: boolean
  /** A new number loads the list again. */
  refresh: number
  onChanged: () => void
}) {
  const locale = useLocale()
  const [data, setData] = useState<SourceAccess | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const load = useCallback(async () => {
    const result = await fetchSourceAccess({ tenantId, homeId })
    if (result.ok) setData(result.body)
    // The company home is no product, so it has no files to allow.
    else if (result.status !== 404) setMessage(result.message)
  }, [tenantId, homeId])

  useEffect(() => {
    void load()
  }, [load, refresh])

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
      {data.withdrawn.length > 0 ? (
        <WithdrawnList
          key={data.withdrawn.map((item) => item.documentId + item.version).join()}
          items={data.withdrawn}
          canApprove={canApprove}
          onDelete={async (items) => {
            setMessage(null)
            const result = await deleteWithdrawnText({ tenantId, homeId }, items)
            if (result.ok) {
              setData(result.body)
              setMessage(t(locale, 'srcLeftDeleted', { count: items.length }))
            } else {
              await load()
              setMessage(result.status === 409 ? t(locale, 'docsStale') : result.message)
            }
            onChanged()
          }}
        />
      ) : null}
    </>
  )
}

const STATES = new Map<string, MessageKey>([
  ['published', 'srcLeftPublished'],
  ['ready', 'srcLeftDraft'],
])

/** Text of files that may no longer be read. A person decides what to delete. */
function WithdrawnList({
  items,
  canApprove,
  onDelete,
}: {
  items: WithdrawnText[]
  canApprove: boolean
  onDelete: (items: WithdrawnText[]) => Promise<void>
}) {
  const locale = useLocale()
  const [chosen, setChosen] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const picked = items.filter((item) => chosen.includes(item.documentId))

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (!window.confirm(t(locale, 'srcLeftAsk', { count: picked.length }))) return
        setBusy(true)
        void onDelete(picked).finally(() => setBusy(false))
      }}
    >
      <fieldset className="check-list" disabled={busy || !canApprove}>
        <legend className="field__label">
          {t(locale, 'srcLeftTitle', { count: items.length })}
        </legend>
        <p className="field__hint">{t(locale, 'srcLeftHint')}</p>
        {items.map((item) => (
          <label key={item.documentId}>
            <input
              type="checkbox"
              checked={chosen.includes(item.documentId)}
              onChange={(event) =>
                setChosen(
                  event.target.checked
                    ? [...chosen, item.documentId]
                    : chosen.filter((id) => id !== item.documentId),
                )
              }
            />{' '}
            {item.kind === 'copy'
              ? t(locale, 'srcLeftCopy', { title: item.title })
              : t(locale, 'srcLeftDocument', {
                  title: item.title,
                  state: t(locale, STATES.get(item.state ?? '') ?? 'srcLeftOld'),
                  count: item.urls.length + item.received.length,
                })}
          </label>
        ))}
      </fieldset>
      {canApprove ? (
        <div className="panel__actions">
          <button
            type="button"
            disabled={busy}
            onClick={() => setChosen(items.map((item) => item.documentId))}
          >
            {t(locale, 'srcLeftAll')}
          </button>
          <button type="submit" disabled={busy || picked.length === 0}>
            {t(locale, 'srcLeftDelete')}
          </button>
        </div>
      ) : null}
    </form>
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
