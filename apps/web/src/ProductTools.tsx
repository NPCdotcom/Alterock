import { useEffect, useState } from 'react'
import { t } from './i18n.ts'
import type { LabelHome } from './labelMaintenanceClient.ts'
import { fetchProductTools, type ProductTools as Tools } from './lessonClient.ts'
import { useLocale } from './LocaleContext.tsx'
import { REFERENCE_REFUSALS, registerReference } from './registeredDocumentClient.ts'

/** Official pages of the tools a product uses. Read only when opened. */
export function ProductTools({
  home: { tenantId, homeId },
  canApprove,
  onRegistered,
}: {
  home: LabelHome
  canApprove: boolean
  onRegistered: () => void
}) {
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<Tools>()
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let current = true
    void fetchProductTools({ tenantId, homeId }).then((result) => {
      if (!current) return
      if (result.ok) setData(result.body)
      else setMessage(result.message)
    })
    return () => {
      current = false
    }
  }, [open, tenantId, homeId])

  async function onRegister(url: string) {
    setBusy(url)
    setMessage(null)
    // For the whole company: the page is public, and other products need it too.
    const result = await registerReference({ tenantId, homeId: '_company' }, url)
    if (result.ok) {
      setData(
        (now) =>
          now && {
            ...now,
            tools: now.tools.map((tool) => ({
              ...tool,
              pages: tool.pages.map((page) =>
                page.url === url ? { ...page, registered: true } : page,
              ),
            })),
          },
      )
      setMessage(t(locale, 'toolsRegistered'))
      onRegistered()
    } else {
      const refusal = REFERENCE_REFUSALS.get(result.message)
      setMessage(refusal ? t(locale, refusal) : result.message)
    }
    setBusy(null)
  }

  const used = data?.tools.filter((tool) => tool.foundIn) ?? []
  const others = data?.tools.filter((tool) => !tool.foundIn) ?? []
  const list = (tools: Tools['tools']) => (
    <ul className="list-plain">
      {tools.map((tool) => (
        <li key={tool.toolId} className="list-row">
          <span className="list-row__title">{tool.name}</span>
          {tool.foundIn ? (
            <p className="list-row__meta">
              {t(locale, 'toolsFoundIn', { path: tool.foundIn })}
            </p>
          ) : null}
          {tool.pages.map((page) => (
            <div key={page.url} className="tool-page">
              <a href={page.url} target="_blank" rel="noreferrer">
                {page.title}
              </a>
              {page.registered ? (
                <span className="list-row__meta">
                  {t(locale, 'toolsIsRegistered')}
                </span>
              ) : canApprove ? (
                <button
                  type="button"
                  disabled={busy !== null}
                  aria-label={`${t(locale, 'toolsRegister')}: ${tool.name} ${page.title}`}
                  onClick={() => void onRegister(page.url)}
                >
                  {t(locale, busy === page.url ? 'regUrlBusy' : 'toolsRegister')}
                </button>
              ) : null}
            </div>
          ))}
        </li>
      ))}
    </ul>
  )

  return (
    <>
      <h3>{t(locale, 'toolsTitle')}</h3>
      <p>{t(locale, 'toolsLead')}</p>
      <div role="status">
        {message ? <p className="panel__message">{message}</p> : null}
      </div>
      <details onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>{t(locale, 'toolsOpen')}</summary>
        {!data ? (
          <p>{t(locale, 'detailLoading')}</p>
        ) : (
          <>
            {homeId === '_company' ? null : data.search === 'read' ? (
              used.length === 0 ? (
                <p>{t(locale, 'toolsNoneFound')}</p>
              ) : null
            ) : (
              <p>
                {t(
                  locale,
                  data.search === 'not_allowed'
                    ? 'toolsNotAllowed'
                    : 'toolsUnreadable',
                )}
              </p>
            )}
            {list(used)}
            {used.length > 0 ? <h4>{t(locale, 'toolsOthers')}</h4> : null}
            {list(others)}
          </>
        )}
      </details>
    </>
  )
}
