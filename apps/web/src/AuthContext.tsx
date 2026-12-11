import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import {
  actorFromPrincipal,
  fetchSwaAuthMe,
  isAgent,
  isApprover,
  type SwaClientPrincipal,
} from './swaAuth.ts'

type AuthState = {
  loading: boolean
  principal: SwaClientPrincipal | null
  canActAsAgent: boolean
  canApproveReflect: boolean
  suggestedActor: string | undefined
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [principal, setPrincipal] = useState<SwaClientPrincipal | null>(null)

  async function refresh() {
    setLoading(true)
    const me = await fetchSwaAuthMe()
    setPrincipal(me.clientPrincipal)
    setLoading(false)
  }

  useEffect(() => {
    void refresh()
  }, [])

  const value: AuthState = {
    loading,
    principal,
    canActAsAgent: isAgent(principal),
    canApproveReflect: isApprover(principal),
    suggestedActor: actorFromPrincipal(principal),
    refresh,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider')
  }
  return ctx
}
