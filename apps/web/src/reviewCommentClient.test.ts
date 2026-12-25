import assert from 'node:assert/strict'
import test from 'node:test'
import { postReopenAnswerDraft, postReviewComment } from './reviewCommentClient.ts'

test('comment is sent with its id so a resend is safe', async () => {
  let sent: { url: string; body: unknown } | undefined
  const result = await postReviewComment(
    { draftId: 'd/1', commentId: 'c1', actor: 'user:a', body: 'ok', verdict: 'good' },
    (async (url: string, init?: RequestInit) => {
      sent = { url, body: JSON.parse(String(init?.body)) }
      return new Response(JSON.stringify({ commentId: 'c1' }))
    }) as typeof fetch,
  )
  assert.equal(result.ok, true)
  assert.deepEqual(sent, {
    url: '/api/answer-drafts/d%2F1/comments',
    body: { commentId: 'c1', actor: 'user:a', body: 'ok', verdict: 'good' },
  })
})

test('undo failure keeps the status even without a JSON body', async () => {
  const result = await postReopenAnswerDraft(
    { draftId: 'd1', actor: 'user:a' },
    (async () => new Response('oops', { status: 409 })) as typeof fetch,
  )
  assert.deepEqual(result, {
    ok: false,
    status: 409,
    message: 'request failed (409)',
  })
})
