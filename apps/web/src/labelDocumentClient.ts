import {
  homeQuery,
  post,
  request,
  type LabelHome,
} from './labelMaintenanceClient.ts'

export type DraftSection = {
  sectionId: string
  heading: string
  body: string
  conflicts: string[]
  problems: string[]
  questions: string[]
  citations: Array<{
    title: string
    kind: 'answer' | 'file' | 'received' | 'unknown'
    url?: string
    quote: string
  }>
}

export type LabelDocument = {
  labelKey: string
  displayName: string
  questions: Array<{ inquiryId: string; title: string; answered: boolean }>
  excludedInquiryIds: string[]
  draft: {
    documentId: string
    state: 'queued' | 'running' | 'ready' | 'failed'
    error?: string
    notes: string[]
    sections: DraftSection[]
    unanswered: Array<{ title: string; missing: string }>
  } | null
  published: {
    documentId: string
    sections: Array<{
      sectionId: string
      heading: string
      body: string
      edited: boolean
    }>
    publishedAt?: string
    publishedBy?: string
    outdated: boolean
    hasPrevious: boolean
    version: number
    /** When a person last published it or confirmed that it is right. */
    confirmedAt?: string
    sourceCheck: {
      at: string
      changed: string[]
      unavailable: boolean
      failed: boolean
    } | null
  } | null
}

export type ReceivedMaterialInput = {
  title: string
  body: string
  givenBy: string
  /** YYYY-MM-DD */
  givenOn: string
}

export type ReceivedMaterial = ReceivedMaterialInput & { materialId: string }

export type LabelDocuments = {
  received: ReceivedMaterial[]
  repository?: string
  include: string[]
  labels: LabelDocument[]
}

export type SectionText = { heading: string; body: string }

export const MAX_BODY = 1000

export const fetchLabelDocuments = (home: LabelHome, fetchImpl?: typeof fetch) =>
  request<LabelDocuments>(
    `/api/label-documents?${homeQuery(home)}`,
    undefined,
    fetchImpl,
  )

export const requestLabelDocument = (
  input: LabelHome & {
    labelKey: string
    include: string[]
    excludedInquiryIds: string[]
    receivedIds: string[]
  },
  fetchImpl?: typeof fetch,
) => post<LabelDocuments>('/api/label-documents', input, fetchImpl)

const act = (documentId: string, action: string, body: unknown, fetchImpl?: typeof fetch) =>
  post<LabelDocuments>(
    `/api/label-documents/${encodeURIComponent(documentId)}/${action}`,
    body,
    fetchImpl,
  )

export const publishLabelDocument = (
  documentId: string,
  input: {
    sections: Array<SectionText & { sectionId: string }>
    replaces?: { documentId: string; keepSectionIds: string[] }
  },
  fetchImpl?: typeof fetch,
) => act(documentId, 'publish', input, fetchImpl)

export const undoLabelDocument = (documentId: string, fetchImpl?: typeof fetch) =>
  act(documentId, 'undo', {}, fetchImpl)

export const dismissLabelDocument = (documentId: string, fetchImpl?: typeof fetch) =>
  act(documentId, 'dismiss', {}, fetchImpl)

export const confirmLabelDocument = (
  documentId: string,
  version: number,
  fetchImpl?: typeof fetch,
) => act(documentId, 'confirm', { version }, fetchImpl)

export const saveReceivedMaterial = (
  { tenantId, homeId }: LabelHome,
  input: ReceivedMaterialInput,
  fetchImpl?: typeof fetch,
) =>
  post<LabelDocuments>('/api/received-materials', { tenantId, homeId, ...input }, fetchImpl)

export const deleteReceivedMaterial = (
  { tenantId, homeId }: LabelHome,
  materialId: string,
  fetchImpl?: typeof fetch,
) =>
  post<LabelDocuments>(
    `/api/received-materials/${encodeURIComponent(materialId)}/delete`,
    { tenantId, homeId },
    fetchImpl,
  )

export function parseInclude(text: string): string[] {
  return [...new Set(text.split('\n').map((line) => line.trim()).filter(Boolean))]
}

/** A failed check blocks publishing until the text itself is corrected. */
export function canPublishSection(section: DraftSection, text: SectionText): boolean {
  const body = text.body.trim()
  return (
    text.heading.trim() !== '' &&
    body !== '' &&
    body.length <= MAX_BODY &&
    (section.problems.length === 0 || body !== section.body)
  )
}
