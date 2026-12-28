import { useState } from 'react'
import './uiChrome.css'
import './review.css'
import { AnswerDraftPanel } from './AnswerDraftPanel.tsx'
import { AnswerReflectionPanel } from './AnswerReflectionPanel.tsx'
import { AuthProvider } from './AuthContext.tsx'
import { DebugModeProvider } from './DebugModeContext.tsx'
import { t } from './i18n.ts'
import { LabelConfirmPanel } from './LabelConfirmPanel.tsx'
import { LabelDocumentPanel } from './LabelDocumentPanel.tsx'
import { LabelMaintenancePanel } from './LabelMaintenancePanel.tsx'
import { LessonPanel } from './LessonPanel.tsx'
import { LocaleProvider } from './LocaleContext.tsx'
import { OperationsDashboardPanel } from './OperationsDashboardPanel.tsx'
import { ReviewWorkspace } from './ReviewWorkspace.tsx'
import { SyncMetricsPanel } from './SyncMetricsPanel.tsx'
import { TopBar, type TopBarSettings } from './TopBar.tsx'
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
  const [adminOpen, setAdminOpen] = useState(false)

  const settings: TopBarSettings = {
    locale,
    theme,
    debug,
    adminOpen,
    onLocaleChange: (next) => {
      applyLocale(next)
      setLocale(next)
    },
    onThemeChange: (next) => {
      applyTheme(next)
      setTheme(next)
    },
    onDebugChange: (next) => {
      applyDebugMode(next)
      setDebug(next)
      if (!next) {
        setAdminOpen(false)
      }
    },
    onAdminChange: setAdminOpen,
  }

  return (
    <LocaleProvider locale={locale}>
      <AuthProvider>
        <DebugModeProvider debug={debug}>
          {debug && adminOpen ? (
            <div className="app">
              <TopBar settings={settings} />
              <main className="admin">
                <aside
                  className="debug-panel"
                  aria-label={t(locale, 'debugMode')}
                >
                  <p className="debug-panel__lead">{t(locale, 'debugLead')}</p>
                  <ul className="app-meta">
                    <li>{t(locale, 'charter')}</li>
                    <li>{t(locale, 'stack')}</li>
                    <li>{t(locale, 'mode')}</li>
                  </ul>
                </aside>
                <LabelMaintenancePanel />
                <LabelDocumentPanel />
                <LessonPanel />
                <SyncMetricsPanel locale={locale} />
                <OperationsDashboardPanel />
                <LabelConfirmPanel />
                <AnswerDraftPanel />
                <AnswerReflectionPanel />
              </main>
            </div>
          ) : (
            <ReviewWorkspace settings={settings} />
          )}
        </DebugModeProvider>
      </AuthProvider>
    </LocaleProvider>
  )
}

export default App
