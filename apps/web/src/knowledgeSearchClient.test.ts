import assert from 'node:assert/strict'
import test from 'node:test'
import {
  fetchInquiryKnowledgeSearch,
  inquiryKnowledgeSearchPath,
} from './knowledgeSearchClient.ts'

test('knowledge search path targets inquiry search API', () => {
  assert.equal(
    inquiryKnowledgeSearchPath('inq-1'),
    '/api/inquiries/inq-1/knowledge/search',
  )
})

test('knowledge search client reads hits', async () => {
  const fetchImpl: typeof fetch = async (input) => {
    assert.equal(String(input), '/api/inquiries/inq-1/knowledge/search')
    return new Response(
      JSON.stringify({
        criteria: {
          mode: 'label_any',
          tenantId: 'debug',
          labelKeys: ['area.auth'],
          generationId: 'gen-1',
          limit: 10,
        },
        hits: [
          {
            documentId: 'doc-1',
            title: 'Auth note',
            matchedLabels: ['area.auth'],
            score: 1,
            citation: {
              documentId: 'doc-1',
              title: 'Auth note',
              excerpt: 'reset password',
              source: { type: 'manual' },
            },
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }

  const result = await fetchInquiryKnowledgeSearch('inq-1', fetchImpl)
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.body.hits[0]?.citation.excerpt, 'reset password')
  }
})
