import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyProposal,
  fetchLabelWork,
  mergesWithoutTarget,
  parseImportFile,
  type LabelChange,
} from './labelMaintenanceClient.ts'

test('parseImportFile keeps only what is sent', () => {
  const item = { externalId: 'a', title: 't', body: '' }
  assert.deepEqual(
    parseImportFile(JSON.stringify({ items: [{ ...item, answer: 'a', note: 'secret' }, item] })),
    [{ ...item, answer: 'a' }, item],
  )
  for (const text of ['', '[]', '{"items":[]}', '{"items":[null]}', '{"items":[{"title":"t"}]}']) {
    assert.equal(parseImportFile(text), null)
  }
})

test('a merge into a new label needs that label selected', () => {
  const base = { reason: '', examples: [], impact: { inquiries: 0, documents: 0 } }
  const changes: LabelChange[] = [
    { ...base, changeId: 'c1', kind: 'add', key: 'area.new', displayName: 'n', aliases: [] },
    { ...base, changeId: 'c2', kind: 'merge', key: 'area.old', intoKey: 'area.new' },
    { ...base, changeId: 'c3', kind: 'merge', key: 'area.x', intoKey: 'area.current' },
  ]
  assert.deepEqual(mergesWithoutTarget(changes, new Set(['c2', 'c3'])), ['c2'])
  assert.deepEqual(mergesWithoutTarget(changes, new Set(['c1', 'c2'])), [])
})

test('requests carry the scope and the selection, and errors keep their status', async () => {
  const calls: Array<[string, unknown]> = []
  const fake = (status: number) =>
    (async (path: string, init?: RequestInit) => {
      calls.push([path, init?.body])
      return Response.json({ message: 'stale' }, { status })
    }) as unknown as typeof fetch
  await fetchLabelWork({ tenantId: 'debug', homeId: 'sikuttar' }, fake(200))
  const result = await applyProposal('p1', [{ changeId: 'c1' }], fake(409))
  assert.deepEqual(calls, [
    ['/api/taxonomy/proposals/latest?tenantId=debug&homeId=sikuttar', undefined],
    ['/api/taxonomy/proposals/p1/apply', '{"changes":[{"changeId":"c1"}]}'],
  ])
  assert.deepEqual(result, { ok: false, status: 409, message: 'stale' })
})
