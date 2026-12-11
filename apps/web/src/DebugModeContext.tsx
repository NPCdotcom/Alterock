import { createContext, useContext, type ReactNode } from 'react'

const DebugModeContext = createContext(false)

export function DebugModeProvider({
  debug,
  children,
}: {
  debug: boolean
  children: ReactNode
}) {
  return (
    <DebugModeContext.Provider value={debug}>
      {children}
    </DebugModeContext.Provider>
  )
}

export function useDebugMode(): boolean {
  return useContext(DebugModeContext)
}
