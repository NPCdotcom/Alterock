import {
  homeQuery,
  post,
  request,
  type LabelHome,
} from './labelMaintenanceClient.ts'

export type RegisteredDocument = {
  documentId: string
  title: string
  body: string
  labels: string[]
  sourceType: 'manual' | 'backlog' | 'github' | 'wiki'
  updatedAt: string
}

export type RegisteredDocuments = { documents: RegisteredDocument[] }

export const fetchRegisteredDocuments = (home: LabelHome, fetchImpl?: typeof fetch) =>
  request<RegisteredDocuments>(
    `/api/knowledge/documents?${homeQuery(home)}`,
    undefined,
    fetchImpl,
  )

/** Sends the version on screen, so a document changed meanwhile is not deleted. */
export const deleteRegisteredDocument = (
  { documentId, updatedAt }: RegisteredDocument,
  fetchImpl?: typeof fetch,
) =>
  post<RegisteredDocuments>(
    `/api/knowledge/documents/${encodeURIComponent(documentId)}/delete`,
    { expectedUpdatedAt: updatedAt },
    fetchImpl,
  )
