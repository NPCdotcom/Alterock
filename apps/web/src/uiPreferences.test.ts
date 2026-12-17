import assert from 'node:assert/strict'
import test from 'node:test'
import { t } from './i18n.ts'

test('i18n keeps operator copy separate from debug internals', () => {
  assert.equal(t('ja', 'headline'), '問い合わせ対応ワークスペース')
  assert.match(t('ja', 'lead'), /一覧から/)
  assert.equal(t('ja', 'reviewTitle'), '回答レビュー')
  assert.match(t('ja', 'debugLead'), /Backlog 受理/)
  assert.equal(t('ja', 'opsTitle'), '問い合わせ一覧')
  assert.match(t('ja', 'labelInquiryHint'), /inquiryId/)
  assert.match(t('ja', 'opsProductIdHint'), /英小文字/)
  assert.match(t('ja', 'opsAddProductLead'), /スラッグ/)
  assert.equal(
    t('ja', 'opsLoaded', { tenant: 'debug', rows: 2, focus: 'all' }),
    '2 件を表示中（debug / all）',
  )
})
