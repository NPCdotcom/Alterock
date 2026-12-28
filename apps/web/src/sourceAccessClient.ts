import { homeQuery, post, request, type LabelHome } from './labelMaintenanceClient.ts'

export type SourceAccess = {
  /** Where issues are sent. This alone allows no reading. */
  issueRepository?: string
  access: {
    allowed: boolean
    repository: string
    paths: string[]
    permission: string
    setBy: string
    setAt: string
  } | null
}

export const fetchSourceAccess = (home: LabelHome, fetchImpl?: typeof fetch) =>
  request<SourceAccess>(
    `/api/catalog/source-access?${homeQuery(home)}`,
    undefined,
    fetchImpl,
  )

export const setSourceAccess = (
  { tenantId, homeId }: LabelHome,
  change: {
    allowed: boolean
    repository: string
    paths: string[]
    permission: string
  },
  fetchImpl?: typeof fetch,
) =>
  post<SourceAccess>(
    '/api/catalog/source-access',
    { tenantId, homeId, ...change },
    fetchImpl,
  )
