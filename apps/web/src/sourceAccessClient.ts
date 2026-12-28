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
  /** Kept text of files that may not be read now. */
  withdrawn: WithdrawnText[]
}

export type WithdrawnText = {
  kind: 'copy' | 'label_document'
  documentId: string
  version: string
  title: string
  urls: string[]
  /** Titles of deleted received materials. */
  received: string[]
  state?: string
}

export const deleteWithdrawnText = (
  { tenantId, homeId }: LabelHome,
  items: WithdrawnText[],
  fetchImpl?: typeof fetch,
) =>
  post<SourceAccess>(
    '/api/catalog/source-access/delete-withdrawn',
    {
      tenantId,
      homeId,
      items: items.map(({ kind, documentId, version }) => ({ kind, documentId, version })),
    },
    fetchImpl,
  )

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
