export type SwaClientPrincipal = {
  identityProvider: string
  userId: string
  userDetails: string
  userRoles: string[]
}

export type SwaAuthMeResponse = {
  clientPrincipal: SwaClientPrincipal | null
}

export function hasRole(
  principal: SwaClientPrincipal | null | undefined,
  role: string,
): boolean {
  if (!principal) return false
  const needle = role.toLowerCase()
  return principal.userRoles.some((r) => r.toLowerCase() === needle)
}

export function isAgent(principal: SwaClientPrincipal | null | undefined): boolean {
  return hasRole(principal, 'agent') || hasRole(principal, 'approver')
}

export function isApprover(
  principal: SwaClientPrincipal | null | undefined,
): boolean {
  return hasRole(principal, 'approver')
}

export function actorFromPrincipal(
  principal: SwaClientPrincipal | null | undefined,
): string | undefined {
  if (!principal) return undefined
  const detail = principal.userDetails.trim()
  if (detail) return `user:${detail}`
  return `user:${principal.userId}`
}

export async function fetchSwaAuthMe(
  fetchImpl: typeof fetch = fetch,
): Promise<SwaAuthMeResponse> {
  try {
    const response = await fetchImpl('/.auth/me')
    if (!response.ok) {
      return { clientPrincipal: null }
    }
    const body = (await response.json()) as SwaAuthMeResponse
    return {
      clientPrincipal: body.clientPrincipal ?? null,
    }
  } catch {
    return { clientPrincipal: null }
  }
}

export const loginPath =
  '/.auth/login/github?post_login_redirect_uri=/'
export const logoutPath = '/.auth/logout?post_logout_redirect_uri=/'
