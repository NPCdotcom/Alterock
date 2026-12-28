import {
  homeQuery,
  post,
  request,
  type LabelHome,
} from './labelMaintenanceClient.ts'
import type { MessageKey } from './i18n.ts'

/** What to say when an address cannot be registered. */
export const REFERENCE_REFUSALS = new Map<string, MessageKey>([
  ['invalid_url', 'regUrlInvalid'],
  ['host_not_listed', 'regUrlHost'],
  ['not_product_file', 'regUrlFile'],
  ['not_allowed', 'regUrlNotAllowed'],
  ['unreadable', 'regUrlUnreadable'],
])

export type RegisteredDocument = {
  documentId: string
  title: string
  body: string
  labels: string[]
  sourceType: 'manual' | 'backlog' | 'github' | 'wiki' | 'web'
  url?: string
  /** False for a copy of a file that may no longer be read. */
  usable: boolean
  updatedAt: string
}

export type RegisteredDocuments = { documents: RegisteredDocument[] }

export const fetchRegisteredDocuments = (home: LabelHome, fetchImpl?: typeof fetch) =>
  request<RegisteredDocuments>(
    `/api/knowledge/documents?${homeQuery(home)}`,
    undefined,
    fetchImpl,
  )

/** Reads the page now. An address already registered gets the current text. */
export const registerReference = (
  { tenantId, homeId }: LabelHome,
  url: string,
  fetchImpl?: typeof fetch,
) =>
  post<RegisteredDocuments>(
    '/api/knowledge/references',
    { tenantId, homeId, url },
    fetchImpl,
  )

export type AnswerGap = {
  inquiryId: string
  issueKey: string
  title: string
  missing: string[]
}

export const fetchAnswerGaps = (home: LabelHome, fetchImpl?: typeof fetch) =>
  request<{ gaps: AnswerGap[] }>(
    `/api/knowledge/gaps?${homeQuery(home)}`,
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
