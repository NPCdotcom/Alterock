import assert from 'node:assert/strict'
import test from 'node:test'
import { deleteRegisteredDocument } from './registeredDocumentClient.ts'

test('deleting sends the version that was on screen', async () => {
  const calls: unknown[] = []
  await deleteRegisteredDocument(
    {
      documentId: 'd/1',
      title: 't',
      body: 'b',
      labels: [],
      sourceType: 'manual',
      updatedAt: '2026-12-25T00:00:00.000Z',
    },
    (async (path: string, init?: RequestInit) => {
      calls.push(path, init?.method, init?.body)
      return Response.json({ documents: [] })
    }) as unknown as typeof fetch,
  )
  assert.deepEqual(calls, [
    '/api/knowledge/documents/d%2F1/delete',
    'POST',
    '{"expectedUpdatedAt":"2026-12-25T00:00:00.000Z"}',
  ])
})
