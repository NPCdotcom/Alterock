import assert from 'node:assert/strict'
import test from 'node:test'
import { sourceTypeName } from './sourceName.ts'

test('every kind of document has a name in both languages', () => {
  for (const type of ['generated', 'manual', 'backlog', 'github', 'wiki']) {
    assert.notEqual(sourceTypeName('ja', type), type)
    assert.notEqual(sourceTypeName('en', type), type)
  }
  assert.equal(sourceTypeName('ja', 'manual'), '手書きの資料')
  assert.equal(sourceTypeName('ja', 'constructor'), 'constructor')
})
