import assert from 'node:assert/strict'
import test from 'node:test'
import {
  canPublishSection,
  parseInclude,
  publishLabelDocument,
  type DraftSection,
} from './labelDocumentClient.ts'

const section: DraftSection = {
  sectionId: 's1',
  heading: 'h',
  body: 'text',
  conflicts: [],
  problems: [],
  questions: [],
  citations: [],
}

test('a heading with a failed check needs its text corrected', () => {
  const failed = { ...section, problems: ['p'] }
  assert.equal(canPublishSection(section, section), true)
  assert.equal(canPublishSection(failed, section), false)
  assert.equal(canPublishSection(failed, { heading: 'new', body: 'text ' }), false)
  assert.equal(canPublishSection(failed, { heading: 'h', body: 'fixed' }), true)
  assert.equal(canPublishSection(section, { heading: ' ', body: 'text' }), false)
  assert.equal(canPublishSection(section, { heading: 'h', body: 'a'.repeat(1001) }), false)
})

test('folder lines are trimmed, without blanks or repeats', () => {
  assert.deepEqual(parseInclude(' src/ \n\nREADME.md\nsrc/\n'), ['src/', 'README.md'])
  assert.deepEqual(parseInclude(''), [])
})

test('publishing sends the selected headings', async () => {
  const calls: unknown[] = []
  await publishLabelDocument('d/1', { sections: [{ sectionId: 's1', heading: 'h', body: 'b' }] }, (async (
    path: string,
    init?: RequestInit,
  ) => {
    calls.push(path, init?.body)
    return Response.json({})
  }) as unknown as typeof fetch)
  assert.deepEqual(calls, [
    '/api/label-documents/d%2F1/publish',
    '{"sections":[{"sectionId":"s1","heading":"h","body":"b"}]}',
  ])
})
