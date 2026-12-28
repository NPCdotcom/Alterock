export type LabelHome = { tenantId: string; homeId: string }

export type LabelView = {
  key: string
  displayName: string
  status: 'active' | 'deprecated' | 'merged'
}

type ChangeBase = {
  changeId: string
  key: string
  reason: string
  examples: string[]
  impact: { inquiries: number; documents: number }
}

export type LabelChange =
  | (ChangeBase & { kind: 'add'; displayName: string; aliases: string[] })
  | (ChangeBase & { kind: 'alias'; aliases: string[] })
  | (ChangeBase & { kind: 'merge'; intoKey: string })
  | (ChangeBase & { kind: 'deprecate' })

export type LabelProposal = {
  proposalId: string
  state: 'queued' | 'running' | 'ready' | 'failed' | 'applied' | 'dismissed'
  inquiryCount: number
  changes: LabelChange[]
  appliedChangeIds: string[]
  error?: string
}

export type LabelWork = {
  inquiryCount: number
  unlabeledCount: number
  proposal: LabelProposal | null
}

export type ImportItem = {
  externalId: string
  title: string
  body: string
  answer?: string
}

export type ClientResult<T> =
  | { ok: true; body: T }
  | { ok: false; status: number; message: string }

export async function request<T>(
  path: string,
  init?: RequestInit,
  fetchImpl: typeof fetch = fetch,
): Promise<ClientResult<T>> {
  try {
    const response = await fetchImpl(path, init)
    const body = (await response.json().catch(() => null)) as
      | (T & { message?: string })
      | null
    return response.ok && body
      ? { ok: true, body }
      : {
          ok: false,
          status: response.status,
          message: body?.message ?? `HTTP ${response.status}`,
        }
  } catch (error) {
    return {
      ok: false,
      status: 0,
      message: error instanceof Error ? error.message : 'request failed',
    }
  }
}

export const post = <T>(path: string, body: unknown, fetchImpl?: typeof fetch) =>
  request<T>(
    path,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    },
    fetchImpl,
  )

export const homeQuery = ({ tenantId, homeId }: LabelHome) =>
  new URLSearchParams({ tenantId, homeId }).toString()

export const fetchLabels = (home: LabelHome, fetchImpl?: typeof fetch) =>
  request<{ labels: LabelView[] }>(
    `/api/taxonomy?${homeQuery(home)}`,
    undefined,
    fetchImpl,
  )

/** Splits on commas and new lines, as people type lists either way. */
export const parseAliases = (text: string) =>
  text.split(/[,、，\n]/).map((word) => word.trim()).filter(Boolean)

export const addLabel = (
  home: LabelHome,
  label: { labelKey: string; displayName: string; aliases: string[] },
  fetchImpl?: typeof fetch,
) =>
  post<{ status: string }>('/api/taxonomy/labels', { ...home, ...label }, fetchImpl)

export const fetchLabelWork = (home: LabelHome, fetchImpl?: typeof fetch) =>
  request<LabelWork>(
    `/api/taxonomy/proposals/latest?${homeQuery(home)}`,
    undefined,
    fetchImpl,
  )

export const requestProposal = (home: LabelHome, fetchImpl?: typeof fetch) =>
  post<LabelWork>('/api/taxonomy/proposals', home, fetchImpl)

export const applyProposal = (
  proposalId: string,
  changes: Array<{ changeId: string; displayName?: string }>,
  fetchImpl?: typeof fetch,
) =>
  post<LabelWork>(
    `/api/taxonomy/proposals/${encodeURIComponent(proposalId)}/apply`,
    { changes },
    fetchImpl,
  )

export const dismissProposal = (proposalId: string, fetchImpl?: typeof fetch) =>
  post<LabelWork>(
    `/api/taxonomy/proposals/${encodeURIComponent(proposalId)}/dismiss`,
    {},
    fetchImpl,
  )

export const importItems = (
  home: LabelHome,
  items: ImportItem[],
  fetchImpl?: typeof fetch,
) =>
  post<{ created: number; skipped: number; answers: number }>(
    '/api/inquiry-imports',
    { ...home, items },
    fetchImpl,
  )

export const classifyUnlabeled = (home: LabelHome, fetchImpl?: typeof fetch) =>
  post<{ queued: number }>('/api/inquiry-imports/classify', home, fetchImpl)

/** Null when the file is not an import file. Extra fields are not sent. */
export function parseImportFile(text: string): ImportItem[] | null {
  try {
    const { items } = JSON.parse(text) as { items?: unknown }
    if (!Array.isArray(items) || items.length === 0) return null
    const picked = items.map(({ externalId, title, body, answer }: ImportItem) => ({
      externalId,
      title,
      body,
      ...(answer !== undefined && { answer }),
    }))
    return picked.every((item) =>
      Object.values(item).every((value) => typeof value === 'string'),
    )
      ? picked
      : null
  } catch {
    return null
  }
}

/** Selected merges whose new target label was left out; these cannot be applied. */
export function mergesWithoutTarget(
  changes: LabelChange[],
  selected: ReadonlySet<string>,
): string[] {
  const unselectedNew = new Set(
    changes
      .filter((change) => change.kind === 'add' && !selected.has(change.changeId))
      .map((change) => change.key),
  )
  return changes
    .filter(
      (change) =>
        change.kind === 'merge' &&
        selected.has(change.changeId) &&
        unselectedNew.has(change.intoKey),
    )
    .map((change) => change.changeId)
}
