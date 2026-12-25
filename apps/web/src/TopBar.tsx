import { useEffect, useRef, type ReactNode } from 'react'
import { useAuth } from './AuthContext.tsx'
import { Avatar } from './Avatar.tsx'
import { DEFAULT_SERVICE_OPERATOR_ACTOR } from './actorDefaults.ts'
import { t } from './i18n.ts'
import type { CatalogTenant } from './operationsDashboardClient.ts'
import { loginPath, logoutPath } from './swaAuth.ts'
import type { Locale, ThemeMode } from './uiPreferences.ts'

export type TopBarSettings = {
  locale: Locale
  theme: ThemeMode
  debug: boolean
  adminOpen: boolean
  onLocaleChange: (locale: Locale) => void
  onThemeChange: (theme: ThemeMode) => void
  onDebugChange: (debug: boolean) => void
  onAdminChange: (open: boolean) => void
}

export function TopBar({
  settings,
  tenants = [],
  tenantId = '',
  onTenantChange,
  children,
}: {
  settings: TopBarSettings
  tenants?: CatalogTenant[]
  tenantId?: string
  onTenantChange?: (tenantId: string) => void
  children?: ReactNode
}) {
  const auth = useAuth()
  const { locale } = settings
  const menu = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (menu.current && !menu.current.contains(event.target as Node)) {
        menu.current.open = false
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && menu.current?.open) {
        menu.current.open = false
        menu.current.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  return (
    <header className="topbar">
      <a
        className="logo"
        href="#/"
        onClick={() => settings.onAdminChange(false)}
      >
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <path d="M3 4h17v13H11l-5 5v-5H3z" fill="var(--blue)" />
          <path
            d="M12 13h17v13h-3v4l-5-4h-9z"
            fill="var(--green)"
            stroke="var(--surface)"
            strokeWidth="2"
          />
        </svg>
        {t(locale, 'brand')}
      </a>
      {children}
      <details ref={menu} className="account">
        <summary
          aria-label={t(locale, 'menuOpen')}
          title={t(locale, 'menuOpen')}
        >
          <Avatar
            actor={auth.suggestedActor ?? DEFAULT_SERVICE_OPERATOR_ACTOR}
            mine
          />
        </summary>
        <div className="account__menu">
          <p className="account__who">
            {auth.loading
              ? t(locale, 'authLoading')
              : auth.principal
                ? auth.principal.userDetails || auth.principal.userId
                : t(locale, 'authAnonymous')}
            {auth.principal ? (
              <small>
                {auth.principal.userRoles
                  .filter((role) => role === 'agent' || role === 'approver')
                  .join(' / ')}
              </small>
            ) : null}
          </p>
          {onTenantChange && tenants.length > 1 ? (
            <label>
              {t(locale, 'opsTenant')}
              <select
                value={tenantId}
                onChange={(event) => onTenantChange(event.target.value)}
              >
                {tenants.map((tenant) => (
                  <option key={tenant.tenantId} value={tenant.tenantId}>
                    {tenant.displayName}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label>
            {t(locale, 'language')}
            <select
              value={locale}
              onChange={(event) =>
                settings.onLocaleChange(event.target.value === 'en' ? 'en' : 'ja')
              }
            >
              <option value="ja">{t(locale, 'localeJa')}</option>
              <option value="en">{t(locale, 'localeEn')}</option>
            </select>
          </label>
          <label>
            {t(locale, 'theme')}
            <select
              value={settings.theme}
              onChange={(event) =>
                settings.onThemeChange(
                  event.target.value === 'dark' ? 'dark' : 'light',
                )
              }
            >
              <option value="light">{t(locale, 'themeLight')}</option>
              <option value="dark">{t(locale, 'themeDark')}</option>
            </select>
          </label>
          <label title={t(locale, 'debugModeHint')}>
            {t(locale, 'debugMode')}
            <input
              type="checkbox"
              checked={settings.debug}
              onChange={(event) => settings.onDebugChange(event.target.checked)}
            />
          </label>
          {settings.debug ? (
            <button
              type="button"
              className="button button--plain"
              onClick={() => settings.onAdminChange(!settings.adminOpen)}
            >
              {t(locale, settings.adminOpen ? 'menuReview' : 'menuAdmin')}
            </button>
          ) : null}
          <a href={auth.principal ? logoutPath : loginPath}>
            {t(locale, auth.principal ? 'authLogout' : 'authLogin')}
          </a>
        </div>
      </details>
    </header>
  )
}
