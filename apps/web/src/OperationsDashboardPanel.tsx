import { useEffect, useState } from 'react'
import { explicitActorOrUndefined } from './actorDefaults.ts'
import { useAuth } from './AuthContext.tsx'
import { useDebugMode } from './DebugModeContext.tsx'
import { Field } from './Field.tsx'
import { t } from './i18n.ts'
import { useLocale } from './LocaleContext.tsx'
import {
  fetchCatalog,
  fetchOperationsInquiries,
  pickDefaultTenantId,
  postCancelPoisonJob,
  postRegisterProduct,
  postRetryPoisonJob,
  productsForTenant,
  visibleCatalogTenants,
  type CatalogProduct,
  type CatalogTenant,
  type OperationsInquiryRow,
} from './operationsDashboardClient.ts'

export function OperationsDashboardPanel() {
  const locale = useLocale()
  const debugMode = useDebugMode()
  const { loading: authLoading, suggestedActor } = useAuth()
  const [tenants, setTenants] = useState<CatalogTenant[]>([])
  /** Full catalog products from the last unscoped GET — tenant switch filters locally. */
  const [catalogProducts, setCatalogProducts] = useState<CatalogProduct[]>([])
  const [products, setProducts] = useState<CatalogProduct[]>([])
  const [tenantId, setTenantId] = useState('')
  const [productId, setProductId] = useState('')
  const [focusAttention, setFocusAttention] = useState(true)
  const [actor, setActor] = useState('')
  const [newProductId, setNewProductId] = useState('')
  const [newDisplayName, setNewDisplayName] = useState('')
  const [newGithubRepo, setNewGithubRepo] = useState('')
  const [rows, setRows] = useState<OperationsInquiryRow[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [hasLoaded, setHasLoaded] = useState(false)

  useEffect(() => {
    if (!suggestedActor) return
    setActor((current) => (current.trim() ? current : suggestedActor))
  }, [suggestedActor])

  useEffect(() => {
    // Avoid 401/empty catalog while SWA principal is still resolving.
    if (authLoading) {
      return
    }

    let cancelled = false
    const ac = new AbortController()
    const requestedDebug = debugMode
    // Clear immediately so a late response cannot keep another tenant's products.
    setCatalogProducts([])
    setProducts([])
    setProductId('')
    void (async () => {
      const catalog = await fetchCatalog({ signal: ac.signal })
      if (cancelled) {
        return
      }
      if (!catalog.ok) {
        if (catalog.message !== 'aborted') {
          setMessage(catalog.message)
        }
        return
      }
      const nextTenantId = pickDefaultTenantId(
        catalog.body.tenants,
        catalog.body.defaultTenantId,
        requestedDebug,
      )
      const scoped = productsForTenant(catalog.body.products, nextTenantId)
      setTenants(visibleCatalogTenants(catalog.body.tenants, requestedDebug))
      setCatalogProducts(catalog.body.products)
      setTenantId(nextTenantId)
      setProducts(scoped)
      setProductId((current) =>
        scoped.some((product) => product.productId === current) ? current : '',
      )
    })()
    return () => {
      cancelled = true
      ac.abort()
    }
  }, [debugMode, authLoading])

  useEffect(() => {
    setRows([])
    setHasLoaded(false)
    setMessage(null)
  }, [tenantId, productId, focusAttention])

  // Tenant switch: reuse cached catalog products (no second GET).
  useEffect(() => {
    const scoped = productsForTenant(catalogProducts, tenantId)
    setProducts(scoped)
    setProductId((current) =>
      scoped.some((product) => product.productId === current) ? current : '',
    )
  }, [tenantId, catalogProducts])

  async function onLoad() {
    setBusy(true)
    setMessage(null)
    const result = await fetchOperationsInquiries({
      tenantId: tenantId.trim() || undefined,
      productId: productId.trim() || undefined,
      focus: focusAttention ? 'attention' : 'all',
    })
    setBusy(false)
    setHasLoaded(true)
    if (!result.ok) {
      setRows([])
      setMessage(result.message)
      return
    }
    setRows(result.body.rows)
    setMessage(
      t(locale, 'opsLoaded', {
        tenant: result.body.tenantId,
        rows: result.body.rows.length,
        focus: result.body.focus,
      }),
    )
  }

  async function onRegisterProduct() {
    if (!tenantId.trim() || !newProductId.trim() || !newDisplayName.trim()) {
      return
    }
    setBusy(true)
    setMessage(null)
    const result = await postRegisterProduct({
      tenantId: tenantId.trim(),
      productId: newProductId.trim(),
      displayName: newDisplayName.trim(),
      githubRepository: newGithubRepo.trim() || undefined,
      actor: explicitActorOrUndefined(actor),
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setMessage(
      t(locale, 'opsProductRegistered', {
        status: result.body.status,
        productId: result.body.product.productId,
      }),
    )
    setNewProductId('')
    setNewDisplayName('')
    setNewGithubRepo('')
    // Refresh full catalog cache so tenant switches stay local-only.
    const catalog = await fetchCatalog()
    if (catalog.ok) {
      setCatalogProducts(catalog.body.products)
      setProductId(result.body.product.productId)
    }
  }

  async function onRetry(jobId: string) {
    setBusy(true)
    setMessage(null)
    const result = await postRetryPoisonJob({
      jobId,
      actor: explicitActorOrUndefined(actor),
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setMessage(t(locale, 'opsRetried', { jobId: result.body.job.jobId }))
    await onLoad()
  }

  async function onCancel(jobId: string) {
    setBusy(true)
    setMessage(null)
    const result = await postCancelPoisonJob({
      jobId,
      actor: explicitActorOrUndefined(actor),
    })
    setBusy(false)
    if (!result.ok) {
      setMessage(result.message)
      return
    }
    setMessage(t(locale, 'opsCancelled', { jobId: result.body.job.jobId }))
    await onLoad()
  }

  return (
    <section className="panel">
      <h2 className="panel__title">{t(locale, 'opsTitle')}</h2>
      <p className="panel__lead">{t(locale, 'opsLead')}</p>
      {!debugMode ? (
        <p className="panel__lead" style={{ marginTop: 0 }}>
          {t(locale, 'opsDebugTenantsHidden')}
        </p>
      ) : null}
      <div className="panel__grid">
        <Field label={t(locale, 'opsTenant')} hint={t(locale, 'opsTenantHint')}>
          <select
            value={tenantId}
            onChange={(event) => setTenantId(event.target.value)}
          >
            {tenants.map((tenant) => (
              <option key={tenant.tenantId} value={tenant.tenantId}>
                {tenant.displayName} ({tenant.tenantId})
                {tenant.kind === 'debug' ? ' · debug' : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label={t(locale, 'opsProduct')}
          hint={t(locale, 'opsProductHint')}
        >
          <select
            value={productId}
            onChange={(event) => setProductId(event.target.value)}
          >
            <option value="">{t(locale, 'opsAllProducts')}</option>
            {products.map((product) => (
              <option key={product.productId} value={product.productId}>
                {product.displayName} ({product.productId})
              </option>
            ))}
          </select>
        </Field>
        <label className="field-check">
          <input
            type="checkbox"
            checked={focusAttention}
            onChange={(event) => setFocusAttention(event.target.checked)}
          />
          <span className="field-check__text">
            <span>{t(locale, 'opsAttentionOnly')}</span>
            <span className="field__hint">{t(locale, 'opsAttentionHint')}</span>
          </span>
        </label>
        <Field label={t(locale, 'opsActor')} hint={t(locale, 'opsActorHint')}>
          <input
            value={actor}
            onChange={(event) => setActor(event.target.value)}
            placeholder={t(locale, 'opsActorPlaceholder')}
          />
        </Field>
        <div className="panel__actions">
          <button type="button" disabled={busy || !tenantId} onClick={onLoad}>
            {t(locale, 'opsLoad')}
          </button>
        </div>

        <fieldset className="panel-card">
          <legend>{t(locale, 'opsAddProduct')}</legend>
          <p className="panel__lead" style={{ margin: 0 }}>
            {t(locale, 'opsAddProductLead')}
          </p>
          <Field
            label={t(locale, 'opsProductId')}
            hint={t(locale, 'opsProductIdHint')}
          >
            <input
              value={newProductId}
              onChange={(event) => setNewProductId(event.target.value)}
              placeholder="portal"
            />
          </Field>
          <Field
            label={t(locale, 'opsProductName')}
            hint={t(locale, 'opsProductNameHint')}
          >
            <input
              value={newDisplayName}
              onChange={(event) => setNewDisplayName(event.target.value)}
            />
          </Field>
          <Field
            label={t(locale, 'opsGithubRepo')}
            hint={t(locale, 'opsGithubHint')}
          >
            <input
              value={newGithubRepo}
              onChange={(event) => setNewGithubRepo(event.target.value)}
              placeholder={t(locale, 'opsGithubPlaceholder')}
            />
          </Field>
          <button
            type="button"
            disabled={
              busy ||
              !tenantId.trim() ||
              !newProductId.trim() ||
              !newDisplayName.trim()
            }
            onClick={onRegisterProduct}
          >
            {t(locale, 'opsRegisterProduct')}
          </button>
        </fieldset>
      </div>
      {message ? <p className="panel__message">{message}</p> : null}
      {!hasLoaded && !message ? (
        <p className="panel__empty">{t(locale, 'opsEmpty')}</p>
      ) : null}
      <ul className="list-plain">
        {rows.map((row) => (
          <li key={row.inquiryId} className="list-row">
            <div className="list-row__title">
              {row.issueKey} · {row.attention}
            </div>
            <div style={{ opacity: 0.85 }}>{row.title}</div>
            <div className="list-row__meta">
              ID: {row.inquiryId}
              <br />
              {t(locale, 'opsTenant')}={row.tenantId} · state={row.state} ·
              products=
              {row.productIds.join(',') || t(locale, 'opsNone')}
            </div>
            <ul style={{ margin: '0.5rem 0 0', paddingLeft: '1.1rem' }}>
              {row.jobs.map((job) => (
                <li key={job.jobId} style={{ marginBottom: '0.35rem' }}>
                  {job.type} · {job.state}
                  {job.state === 'poison' ? (
                    <>
                      {' '}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onRetry(job.jobId)}
                      >
                        {t(locale, 'opsRetry')}
                      </button>{' '}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onCancel(job.jobId)}
                      >
                        {t(locale, 'opsCancel')}
                      </button>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  )
}
