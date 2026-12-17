import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  applySegmentTexts,
  draftCanReflect,
  draftCanReview,
  draftCanSubmit,
  draftIsEditable,
  inquirySearchPath,
} from './reviewWorkspaceModel.ts'

test('review vessel gates follow draft status', () => {
  assert.equal(draftIsEditable('draft'), true)
  assert.equal(draftIsEditable('rejected'), true)
  assert.equal(draftIsEditable('in_review'), false)
  assert.equal(draftCanSubmit('draft'), true)
  assert.equal(draftCanReview('in_review'), true)
  assert.equal(draftCanReview('draft'), false)
  assert.equal(draftCanReflect('approved'), true)
  assert.equal(draftCanReflect('in_review'), false)
})

test('segment text edits keep citation ids', () => {
  const next = applySegmentTexts(
    [
      {
        segmentId: 'seg-1',
        kind: 'fact',
        text: 'old',
        citationDocumentIds: ['doc-1'],
      },
    ],
    ['new'],
  )
  assert.equal(next[0]?.text, 'new')
  assert.deepEqual(next[0]?.citationDocumentIds, ['doc-1'])
  assert.equal(next[0]?.segmentId, 'seg-1')
})

test('inquiry search path encodes id', () => {
  assert.equal(
    inquirySearchPath('abc/def'),
    '/api/inquiries/abc%2Fdef/knowledge/search',
  )
})

test('ReviewWorkspace is the App face', () => {
  const appPath = join(dirname(fileURLToPath(import.meta.url)), 'App.tsx')
  const source = readFileSync(appPath, 'utf8')
  assert.match(source, /ReviewWorkspace/)
  assert.match(source, /from '\.\/ReviewWorkspace\.tsx'/)
})
