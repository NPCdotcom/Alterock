import { useAuth } from './AuthContext.tsx'
import { t } from './i18n.ts'
import { loginPath, logoutPath } from './swaAuth.ts'
import type { Locale, ThemeMode } from './uiPreferences.ts'

type TopBarProps = {
  locale: Locale
  theme: ThemeMode
  debug: boolean
  onLocaleChange: (locale: Locale) => void
  onThemeChange: (theme: ThemeMode) => void
  onDebugChange: (debug: boolean) => void
}

export function TopBar({
  locale,
  theme,
  debug,
  onLocaleChange,
  onThemeChange,
  onDebugChange,
}: TopBarProps) {
  const auth = useAuth()

  return (
    <header className="topbar">
      <div className="topbar__brand" aria-label={t(locale, 'brand')}>
        {t(locale, 'brand')}
      </div>
      <div className="topbar__controls">
        <div className="topbar__auth" aria-live="polite">
          {auth.loading ? (
            <span className="topbar__auth-status">{t(locale, 'authLoading')}</span>
          ) : auth.principal ? (
            <>
              <span className="topbar__auth-status">
                {t(locale, 'authSignedInAs')}: {auth.principal.userDetails || auth.principal.userId}
              </span>
              <span className="topbar__auth-roles" title={t(locale, 'authRoles')}>
                {auth.principal.userRoles.filter((r) => r !== 'anonymous').join(', ')}
              </span>
              <a className="topbar__auth-link" href={logoutPath}>
                {t(locale, 'authLogout')}
              </a>
            </>
          ) : (
            <>
              <span className="topbar__auth-status">{t(locale, 'authAnonymous')}</span>
              <a className="topbar__auth-link" href={loginPath}>
                {t(locale, 'authLogin')}
              </a>
            </>
          )}
        </div>
        <label className="topbar__field">
          <span className="topbar__label">{t(locale, 'language')}</span>
          <select
            className="topbar__select"
            value={locale}
            onChange={(event) =>
              onLocaleChange(event.target.value === 'en' ? 'en' : 'ja')
            }
            aria-label={t(locale, 'language')}
          >
            <option value="ja">{t(locale, 'localeJa')}</option>
            <option value="en">{t(locale, 'localeEn')}</option>
          </select>
        </label>
        <div
          className="topbar__segment"
          role="group"
          aria-label={t(locale, 'theme')}
        >
          <button
            type="button"
            className={
              theme === 'light'
                ? 'topbar__segment-btn is-active'
                : 'topbar__segment-btn'
            }
            onClick={() => onThemeChange('light')}
          >
            {t(locale, 'themeLight')}
          </button>
          <button
            type="button"
            className={
              theme === 'dark'
                ? 'topbar__segment-btn is-active'
                : 'topbar__segment-btn'
            }
            onClick={() => onThemeChange('dark')}
          >
            {t(locale, 'themeDark')}
          </button>
        </div>
        <label
          className="topbar__debug"
          title={t(locale, 'debugModeHint')}
        >
          <input
            type="checkbox"
            checked={debug}
            onChange={(event) => onDebugChange(event.target.checked)}
          />
          <span>{t(locale, 'debugMode')}</span>
        </label>
      </div>
    </header>
  )
}
