export type ThemeMode = 'light' | 'dark'
export type Locale = 'ja' | 'en'

const THEME_KEY = 'alterock.theme'
const LOCALE_KEY = 'alterock.locale'
const DEBUG_KEY = 'alterock.debug'

export function readStoredTheme(): ThemeMode {
  const value = localStorage.getItem(THEME_KEY)
  return value === 'dark' ? 'dark' : 'light'
}

export function readStoredLocale(): Locale {
  const value = localStorage.getItem(LOCALE_KEY)
  if (value === 'en' || value === 'ja') {
    return value
  }
  return navigator.language.toLowerCase().startsWith('ja') ? 'ja' : 'en'
}

export function readStoredDebugMode(): boolean {
  try {
    const params = new URLSearchParams(window.location.search)
    const fromQuery = params.get('debug')
    if (fromQuery === '1' || fromQuery === 'true') {
      return true
    }
    if (fromQuery === '0' || fromQuery === 'false') {
      return false
    }
  } catch {
    // ignore
  }
  return localStorage.getItem(DEBUG_KEY) === '1'
}

export function applyTheme(theme: ThemeMode): void {
  document.documentElement.dataset.theme = theme
  localStorage.setItem(THEME_KEY, theme)
}

export function applyLocale(locale: Locale): void {
  document.documentElement.lang = locale
  localStorage.setItem(LOCALE_KEY, locale)
}

export function applyDebugMode(debug: boolean): void {
  document.documentElement.dataset.debug = debug ? '1' : '0'
  localStorage.setItem(DEBUG_KEY, debug ? '1' : '0')
}

export function bootstrapUiPreferences(): {
  theme: ThemeMode
  locale: Locale
  debug: boolean
} {
  const theme = readStoredTheme()
  const locale = readStoredLocale()
  const debug = readStoredDebugMode()
  applyTheme(theme)
  applyLocale(locale)
  applyDebugMode(debug)
  return { theme, locale, debug }
}
