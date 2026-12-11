import { createContext, useContext, type ReactNode } from 'react'
import type { Locale } from './uiPreferences.ts'

const LocaleContext = createContext<Locale>('ja')

export function LocaleProvider({
  locale,
  children,
}: {
  locale: Locale
  children: ReactNode
}) {
  return (
    <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>
  )
}

export function useLocale(): Locale {
  return useContext(LocaleContext)
}
