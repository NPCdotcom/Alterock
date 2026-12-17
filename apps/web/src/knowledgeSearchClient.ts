export type KnowledgeSearchHit = {
  documentId: string
  title: string
  matchedLabels: string[]
  score: number
  citation: {
    documentId: string
    title: string
    excerpt: string
    source: { type: string; url?: string; title?: string }
  }
}

export type KnowledgeSearchResponse = {
  criteria: {
    mode: 'label_any'
    tenantId: string
    labelKeys: string[]
    generationId: string
    limit: number
  }
  hits: KnowledgeSearchHit[]
}

export function inquiryKnowledgeSearchPath(inquiryId: string): string {
  return `/api/inquiries/${encodeURIComponent(inquiryId)}/knowledge/search`
}

export async function fetchInquiryKnowledgeSearch(
  inquiryId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<
  | { ok: true; body: KnowledgeSearchResponse }
  | { ok: false; status: number; message: string }
> {
  const response = await fetchImpl(inquiryKnowledgeSearchPath(inquiryId))
  const body = (await response.json()) as KnowledgeSearchResponse & {
    message?: string
  }
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: body.message ?? `GET search failed (${response.status})`,
    }
  }
  return { ok: true, body }
}
