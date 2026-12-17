import { useState } from 'react'
import './App.css'
import './TopBar.css'
import './uiChrome.css'
import { AnswerDraftPanel } from './AnswerDraftPanel.tsx'
import { AnswerReflectionPanel } from './AnswerReflectionPanel.tsx'
import { AuthProvider } from './AuthContext.tsx'
import { DebugModeProvider } from './DebugModeContext.tsx'
import { t } from './i18n.ts'
import { LabelConfirmPanel } from './LabelConfirmPanel.tsx'
import { LocaleProvider } from './LocaleContext.tsx'
import { OperationsDashboardPanel } from './OperationsDashboardPanel.tsx'
import { ReviewWorkspace } from './ReviewWorkspace.tsx'
import { TopBar } from './TopBar.tsx'
import {
  applyDebugMode,
  applyLocale,
  applyTheme,
  bootstrapUiPreferences,
  type Locale,
  type ThemeMode,
} from './uiPreferences.ts'

const initialPrefs = bootstrapUiPreferences()

function App() {
  const [locale, setLocale] = useState<Locale>(initialPrefs.locale)
  const [theme, setTheme] = useState<ThemeMode>(initialPrefs.theme)
  const [debug, setDebug] = useState(initialPrefs.debug)

  return (
    <LocaleProvider locale={locale}>
      <AuthProvider>
        <DebugModeProvider debug={debug}>
          <TopBar
            locale={locale}
            theme={theme}
            debug={debug}
            onLocaleChange={(next) => {
              applyLocale(next)
              setLocale(next)
            }}
            onThemeChange={(next) => {
              applyTheme(next)
              setTheme(next)
            }}
            onDebugChange={(next) => {
              applyDebugMode(next)
              setDebug(next)
            }}
          />
          <main className="app-shell app-shell--review">
            <p className="app-kicker">{t(locale, 'brand')}</p>
            <h1>{t(locale, 'headline')}</h1>
            <p className="app-lead">{t(locale, 'lead')}</p>
            {debug ? (
              <aside className="debug-panel" aria-label={t(locale, 'debugMode')}>
                <p className="debug-panel__lead">{t(locale, 'debugLead')}</p>
                <ul className="app-meta">
                  <li>{t(locale, 'charter')}</li>
                  <li>{t(locale, 'stack')}</li>
                  <li>{t(locale, 'mode')}</li>
                </ul>
              </aside>
            ) : null}
            <ReviewWorkspace />
            {debug ? (
              <>
                <OperationsDashboardPanel />
                <LabelConfirmPanel />
                <AnswerDraftPanel />
                <AnswerReflectionPanel />
              </>
            ) : null}
          </main>
        </DebugModeProvider>
      </AuthProvider>
    </LocaleProvider>
  )
}

export default App
