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
  actorInitial,
  answersChangedElsewhere,
  countStages,
  filterRows,
  formatWhen,
  inquiryHash,
  inquiryIdFromHash,
  numberCitations,
  prepStepOf,
  rowIsAhead,
  safeHttpUrl,
  splitEvidence,
} from './reviewWorkspaceModel.ts'

test('review vessel gates follow draft status', () => {
  assert.equal(draftIsEditable('draft'), true)
  assert.equal(draftIsEditable('rejected'), true)
  assert.equal(draftIsEditable('in_review'), true)
  assert.equal(draftIsEditable('approved'), false)
  assert.equal(draftIsEditable(undefined), false)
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

test('ReviewWorkspace is the App face', () => {
  const appPath = join(dirname(fileURLToPath(import.meta.url)), 'App.tsx')
  const source = readFileSync(appPath, 'utf8')
  assert.match(source, /ReviewWorkspace/)
  assert.match(source, /from '\.\/ReviewWorkspace\.tsx'/)
})

type Row = Parameters<typeof countStages>[0][number]

function row(inquiryId: string, over: Partial<Row> = {}): Row {
  return {
    inquiryId,
    tenantId: 't',
    issueKey: 'S-1',
    title: 'q',
    state: 'classified',
    classificationStatus: 'classified',
    labelConfirmationStatus: 'proposed',
    productIds: [],
    attention: 'none',
    jobs: [],
    createdAt: '2026-12-25T00:00:00.000Z',
    ...over,
  }
}

const answer = (status: NonNullable<Row['answer']>['status']) => ({
  draftId: 'd',
  status,
  excerpt: '',
  citationCount: 0,
  updatedAt: '2026-12-25T00:00:00.000Z',
})

test('filters count every inquiry exactly once', () => {
  const rows = [
    row('a'),
    row('b', { answer: answer('draft') }),
    row('c', { answer: answer('in_review') }),
    row('d', { answer: answer('approved') }),
    row('e', { answer: answer('rejected') }),
  ]
  assert.deepEqual(countStages(rows), { all: 5, prep: 2, wait: 1, ok: 1, ng: 1 })
  assert.deepEqual(filterRows(rows, 'wait').map((r) => r.inquiryId), ['c'])
  assert.equal(filterRows(rows, 'all').length, 5)
})

test('list tells what is needed before review', () => {
  assert.equal(prepStepOf(row('a')), 'prepLabels')
  assert.equal(
    prepStepOf(row('a', { classificationStatus: 'pending' })),
    'prepClassifying',
  )
  assert.equal(
    prepStepOf(row('a', { labelConfirmationStatus: 'confirmed' })),
    'prepNoAnswer',
  )
  assert.equal(prepStepOf(row('a', { answer: answer('draft') })), 'prepDraft')
})

test('evidence is numbered in citation order and split by origin', () => {
  const numbers = numberCitations([
    { segmentId: '1', kind: 'fact', text: 'x', citationDocumentIds: ['p', 'd'] },
    { segmentId: '2', kind: 'fact', text: 'y', citationDocumentIds: ['d', 'gone'] },
  ])
  assert.deepEqual([...numbers], [['p', 1], ['d', 2], ['gone', 3]])
  const hit = (documentId: string, type: string, matchedLabels = ['a']) => ({
    documentId,
    title: documentId,
    matchedLabels,
    score: 1,
    citation: { documentId, title: documentId, excerpt: '', source: { type } },
  })
  const split = splitEvidence(
    [
      hit('extra', 'wiki'),
      hit('d', 'web', []),
      hit('p', 'backlog'),
      hit('unused page', 'web', []),
    ],
    numbers,
  )
  assert.deepEqual(split.documents.map((h) => h.documentId), ['d', 'extra'])
  assert.deepEqual(split.past.map((h) => h.documentId), ['p'])
  assert.deepEqual(split.missingNumbers, [3])
})

test('only web addresses become links', () => {
  assert.equal(safeHttpUrl('https://example.com'), 'https://example.com')
  assert.equal(safeHttpUrl('javascript:alert(1)'), undefined)
  assert.equal(safeHttpUrl(undefined), undefined)
})

test('names, dates and addresses', () => {
  assert.equal(actorInitial('user:alice'), 'A')
  const now = new Date(2026, 11, 25, 12)
  assert.match(formatWhen(new Date(2026, 11, 25, 9, 5).toISOString(), 'ja', now), /9:05/)
  assert.equal(formatWhen(new Date(2026, 11, 18).toISOString(), 'ja', now), '12/18')
  assert.equal(formatWhen(new Date(2025, 0, 2).toISOString(), 'ja', now), '2025/1/2')
  assert.equal(formatWhen('broken', 'ja', now), '')
  assert.equal(inquiryIdFromHash(inquiryHash('a/b')), 'a/b')
  assert.equal(inquiryIdFromHash('#/'), null)
  assert.equal(inquiryIdFromHash('#/inquiries/%E0%A4%A'), null)
})

const at = (updatedAt: string) => ({ ...answer('draft'), updatedAt })

test('the open inquiry is read again only when the list has news', () => {
  const draft = { updatedAt: '2026-12-25T01:00:00.000Z' } as never
  const known = { outbox: [], draft, comments: [] }
  assert.equal(rowIsAhead(row('a', { answer: at('2026-12-25T01:00:00.000Z') }), known), false)
  assert.equal(rowIsAhead(row('a', { answer: at('2026-12-25T00:59:00.000Z') }), known), false)
  assert.equal(rowIsAhead(row('a', { answer: at('2026-12-25T01:00:01.000Z') }), known), true)
  assert.equal(rowIsAhead(row('a', { commentCount: 1 }), known), true)
  assert.equal(rowIsAhead(row('a', { commentCount: 1 }), { outbox: [] }), false)
})

test('update delay counts only changes made by others', () => {
  const before = [row('a', { answer: at('1') }), row('b', { answer: at('1') }), row('c')]
  const after = [
    row('a', { answer: at('2') }),
    row('b', { answer: at('3') }),
    row('c'),
    row('new', { answer: at('9') }),
  ]
  assert.deepEqual(
    answersChangedElsewhere(before, after, (id) => (id === 'b' ? '3' : undefined)),
    ['2'],
  )
})
