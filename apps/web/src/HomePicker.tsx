import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { useAuth } from './AuthContext.tsx'
import { useDebugMode } from './DebugModeContext.tsx'
import { Field } from './Field.tsx'
import { t } from './i18n.ts'
import type { LabelHome } from './labelMaintenanceClient.ts'
import { useLocale } from './LocaleContext.tsx'
import {
  fetchCatalog,
  productsForTenant,
  visibleCatalogTenants,
} from './operationsDashboardClient.ts'

type HomeOption = LabelHome & { name: string }

/** Chooses the company or product whose labels and documents are shown. */
export function HomePicker({
  children,
}: {
  children: (
    home: LabelHome,
    roles: { canAct: boolean; canApprove: boolean },
  ) => ReactNode
}) {
  const locale = useLocale()
  const debugMode = useDebugMode()
  const { loading, canActAsAgent, canApproveReflect } = useAuth()
  const [homes, setHomes] = useState<HomeOption[]>([])
  const [homeIndex, setHomeIndex] = useState(0)
  const [message, setMessage] = useState<string | null>(null)
  const home = homes[homeIndex]

  useEffect(() => {
    if (loading) return
    const abort = new AbortController()
    void fetchCatalog({ signal: abort.signal }).then((result) => {
      if (abort.signal.aborted) return
      if (!result.ok) {
        setMessage(result.message)
        return
      }
      const { tenants, products } = result.body
      const next = visibleCatalogTenants(tenants, debugMode).flatMap((tenant) => [
        ...productsForTenant(products, tenant.tenantId).map((product) => ({
          tenantId: tenant.tenantId,
          homeId: product.productId,
          name: `${tenant.displayName} / ${product.displayName}`,
        })),
        {
          tenantId: tenant.tenantId,
          homeId: '_company',
          name: `${tenant.displayName} / ${t(locale, 'labelsCompany')}`,
        },
      ])
      setHomes(next)
      setHomeIndex(0)
    })
    return () => abort.abort()
  }, [loading, debugMode, locale])

  return (
    <>
      <div className="panel__grid">
        <Field label={t(locale, 'labelsHome')}>
          <select
            value={homeIndex}
            onChange={(event) => setHomeIndex(Number(event.target.value))}
          >
            {homes.map((item, index) => (
              <option key={`${item.tenantId}/${item.homeId}`} value={index}>
                {item.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {message ? <p className="panel__message">{message}</p> : null}
      {home ? (
        <Fragment key={`${home.tenantId}/${home.homeId}`}>
          {children(home, { canAct: canActAsAgent, canApprove: canApproveReflect })}
        </Fragment>
      ) : null}
    </>
  )
}
