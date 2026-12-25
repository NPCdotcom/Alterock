import { useCallback, useEffect, useRef, useState } from 'react'
import {
  DEFAULT_SERVICE_OPERATOR_ACTOR,
  explicitActorOrUndefined,
} from './actorDefaults.ts'
import { useAuth } from './AuthContext.tsx'
import { useDebugMode } from './DebugModeContext.tsx'
import { Icon } from './Icon.tsx'
import { t } from './i18n.ts'
import { InquiryDetail } from './InquiryDetail.tsx'
import { InquiryList } from './InquiryList.tsx'
import { useLocale } from './LocaleContext.tsx'
import {
  fetchCatalog,
  fetchOperationsInquiries,
  pickDefaultTenantId,
  visibleCatalogTenants,
  type CatalogTenant,
  type OperationsInquiryRow,
} from './operationsDashboardClient.ts'
import {
  countStages,
  filterRows,
  inquiryIdFromHash,
  STAGE_LABEL,
  STAGES,
  type StageFilter,
} from './reviewWorkspaceModel.ts'
import { TopBar, type TopBarSettings } from './TopBar.tsx'

const FILTERS: StageFilter[] = ['all', ...STAGES]

export function ReviewWorkspace({ settings }: { settings: TopBarSettings }) {
  const locale = useLocale()
  const auth = useAuth()
  const debugMode = useDebugMode()
  const [tenants, setTenants] = useState<CatalogTenant[]>([])
  const [tenantId, setTenantId] = useState('')
  const [rows, setRows] = useState<OperationsInquiryRow[] | null>(null)
  const [replyMode, setReplyMode] = useState<'mock' | 'live'>('live')
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<StageFilter>('all')
  const [selectedId, setSelectedId] = useState(() =>
    inquiryIdFromHash(window.location.hash),
  )
  const dirty = useRef(false)
  const listRequest = useRef(0)

  const actor =
    explicitActorOrUndefined(auth.suggestedActor ?? '') ??
    DEFAULT_SERVICE_OPERATOR_ACTOR
  // Without a principal the API runs in its local open mode.
  const canApprove = auth.canApproveReflect || !auth.principal

  const loadRows = useCallback(
    async (nextTenantId: string) => {
      const request = ++listRequest.current
      const list = await fetchOperationsInquiries({
        tenantId: nextTenantId || undefined,
      })
      if (request !== listRequest.current) {
        return
      }
      if (!list.ok) {
        setError(
          list.status === 0
            ? t(locale, 'errNetwork')
            : t(locale, 'errGeneric', { reason: list.message }),
        )
        return
      }
      setError(null)
      setRows(list.body.rows)
      setReplyMode(list.body.backlogReplyMode ?? 'live')
    },
    [locale],
  )

  const loadCatalog = useCallback(async () => {
    const catalog = await fetchCatalog()
    if (!catalog.ok) {
      setError(
        catalog.status === 0
          ? t(locale, 'errNetwork')
          : t(locale, 'errGeneric', { reason: catalog.message }),
      )
      return
    }
    setTenants(visibleCatalogTenants(catalog.body.tenants, debugMode))
    const next = pickDefaultTenantId(
      catalog.body.tenants,
      catalog.body.defaultTenantId,
      debugMode,
    )
    setTenantId(next)
    await loadRows(next)
  }, [debugMode, loadRows, locale])

  useEffect(() => {
    if (!auth.loading) {
      void loadCatalog()
    }
  }, [auth.loading, loadCatalog])

  // Teammates work on the same list, so refresh when the person comes back.
  useEffect(() => {
    const onFocus = () => {
      if (tenantId) {
        void loadRows(tenantId)
      }
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [tenantId, loadRows])

  // The address holds the open inquiry, so links and the back button work.
  useEffect(() => {
    let current = window.location.hash
    const onHashChange = () => {
      const next = window.location.hash
      if (next === current) {
        return
      }
      if (dirty.current && !window.confirm(t(locale, 'answerLeaveConfirm'))) {
        window.history.replaceState(null, '', current || '#/')
        return
      }
      dirty.current = false
      current = next
      setSelectedId(inquiryIdFromHash(next))
    }
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty.current) {
        event.preventDefault()
      }
    }
    window.addEventListener('hashchange', onHashChange)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('hashchange', onHashChange)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [locale])

  const onDirtyChange = useCallback((next: boolean) => {
    dirty.current = next
  }, [])

  const counts = countStages(rows ?? [])
  const visible = filterRows(rows ?? [], filter)
  const companyName =
    tenants.find((tenant) => tenant.tenantId === tenantId)?.displayName ?? ''

  return (
    <div className="app">
      <TopBar
        settings={settings}
        tenants={tenants}
        tenantId={tenantId}
        onTenantChange={(next) => {
          window.location.hash = '#/'
          setTenantId(next)
          setRows(null)
          void loadRows(next)
        }}
      >
        <nav className="filters" aria-label={t(locale, 'navLabel')}>
          {FILTERS.map((item) => (
            <button
              key={item}
              type="button"
              className={`filter filter--${item}`}
              aria-pressed={filter === item}
              onClick={() => setFilter(item)}
            >
              <Icon name={item} />
              {t(locale, item === 'all' ? 'filterAll' : STAGE_LABEL[item])}
              <b>{counts[item]}</b>
            </button>
          ))}
        </nav>
      </TopBar>
      <main className={selectedId ? 'workspace has-detail' : 'workspace'}>
        <div className="workspace__list">
          {error ? (
            <div className="notice notice--error" role="alert">
              <Icon name="alert" />
              <span>{error}</span>
              <button
                type="button"
                className="button button--plain"
                onClick={() => void loadCatalog()}
              >
                {t(locale, 'listRetry')}
              </button>
            </div>
          ) : null}
          {rows ? (
            <InquiryList
              rows={visible}
              selectedId={selectedId}
              companyName={companyName}
              locale={locale}
            />
          ) : error ? null : (
            <p className="workspace__empty">{t(locale, 'reviewListLoading')}</p>
          )}
          {rows && visible.length === 0 ? (
            <p className="workspace__empty">{t(locale, 'listNone')}</p>
          ) : null}
        </div>
        {selectedId ? (
          <InquiryDetail
            key={selectedId}
            inquiryId={selectedId}
            row={rows?.find((row) => row.inquiryId === selectedId)}
            companyName={companyName}
            actor={actor}
            canApprove={canApprove}
            replyMode={replyMode}
            locale={locale}
            onBack={() => {
              window.location.hash = '#/'
            }}
            onChanged={() => void loadRows(tenantId)}
            onDirtyChange={onDirtyChange}
          />
        ) : null}
      </main>
    </div>
  )
}
