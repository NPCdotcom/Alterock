import { useCallback, useEffect, useRef, useState } from 'react'
import {
  DEFAULT_SERVICE_OPERATOR_ACTOR,
  explicitActorOrUndefined,
} from './actorDefaults.ts'
import { useAuth } from './AuthContext.tsx'
import { useDebugMode } from './DebugModeContext.tsx'
import { Icon } from './Icon.tsx'
import { t } from './i18n.ts'
import { InquiryDetail, type LeaveGuard } from './InquiryDetail.tsx'
import { InquiryList } from './InquiryList.tsx'
import { inquiryStore } from './inquiryStore.ts'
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
  answersChangedElsewhere,
  countStages,
  filterRows,
  inquiryIdFromHash,
  STAGE_LABEL,
  STAGES,
  type StageFilter,
} from './reviewWorkspaceModel.ts'
import { measureReaction, recordMetric } from './syncMetrics.ts'
import { TopBar, type TopBarSettings } from './TopBar.tsx'

const FILTERS: StageFilter[] = ['all', ...STAGES]
const REFRESH_MS = 10_000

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
  const guard = useRef<LeaveGuard | null>(null)
  const lastList = useRef<{ rows: OperationsInquiryRow[]; at: number } | null>(
    null,
  )
  const listRequest = useRef(0)

  const actor =
    explicitActorOrUndefined(auth.suggestedActor ?? '') ??
    DEFAULT_SERVICE_OPERATOR_ACTOR
  // Without a principal the API runs in its local open mode.
  const canApprove = auth.canApproveReflect || !auth.principal

  const loadRows = useCallback(
    async (nextTenantId: string) => {
      const request = ++listRequest.current
      const started = Date.now()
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
      const { rows, serverTime } = list.body
      const seen = lastList.current
      // After a longer break the delay says nothing about the system.
      if (serverTime && seen && started - seen.at < 3 * REFRESH_MS) {
        const travel = (Date.now() - started) / 2
        for (const updatedAt of answersChangedElsewhere(
          seen.rows,
          rows,
          (id) => inquiryStore.get(id).draft?.updatedAt,
        )) {
          recordMetric(
            'spread',
            Date.parse(serverTime) - Date.parse(updatedAt) + travel,
          )
        }
      }
      lastList.current = { rows, at: Date.now() }
      setRows(rows)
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

  // Teammates work on the same list, so keep it fresh while it is being looked at.
  useEffect(() => {
    if (!tenantId) {
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const wait = () => {
      clearTimeout(timer)
      if (!stopped && document.visibilityState === 'visible') {
        timer = setTimeout(refresh, REFRESH_MS)
      }
    }
    const refresh = () => {
      void loadRows(tenantId).finally(wait)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        refresh()
      } else {
        clearTimeout(timer)
      }
    }
    wait()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [tenantId, loadRows])

  // The address holds the open inquiry, so links and the back button work.
  useEffect(() => {
    let current = window.location.hash
    let leaving = false
    const onHashChange = async () => {
      if (leaving || window.location.hash === current) {
        return
      }
      if (guard.current) {
        leaving = true
        const saved = (await guard.current.flush?.()) ?? false
        leaving = false
        if (!saved && !window.confirm(t(locale, 'answerLeaveConfirm'))) {
          window.history.replaceState(null, '', current || '#/')
          return
        }
      }
      measureReaction()
      guard.current = null
      current = window.location.hash
      setSelectedId(inquiryIdFromHash(current))
    }
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (guard.current || inquiryStore.hasUnsentComments()) {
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

  const onGuardChange = useCallback((next: LeaveGuard | null) => {
    guard.current = next
  }, [])
  const onChanged = useCallback(
    () => void loadRows(tenantId),
    [tenantId, loadRows],
  )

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
          lastList.current = null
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
            onChanged={onChanged}
            onGuardChange={onGuardChange}
          />
        ) : null}
      </main>
    </div>
  )
}
