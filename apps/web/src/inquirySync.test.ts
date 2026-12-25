import assert from 'node:assert/strict'
import test from 'node:test'
import { InquiryStore } from './inquiryStore.ts'
import {
  discardComment,
  refreshInquiry,
  runInquiryJob,
  sendComment,
  type InquiryApi,
} from './inquirySync.ts'
import { recordMetric, resetMetrics, summarizeMetrics } from './syncMetrics.ts'

const tick = () => new Promise((resolve) => setImmediate(resolve))
const ok = <T>(body: T) => ({ ok: true as const, body })

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const draft = (updatedAt: string, status = 'draft') => ({
  draftId: 'd1',
  status,
  title: 't',
  segments: [],
  updatedAt,
})

function api(over: Record<string, unknown> = {}): InquiryApi {
  return {
    labels: async () => ok({ labelConfirmationStatus: 'confirmed', labels: [] }),
    draft: async () => ok(draft('1')),
    comments: async () => ok({ comments: [] }),
    search: async () => ok({ hits: [] }),
    reflection: async () => ({ ok: false, status: 404, message: '' }),
    ...over,
  } as unknown as InquiryApi
}

const comment = {
  commentId: 'c1',
  draftId: 'd1',
  actor: 'user:a',
  body: 'hello',
  createdAt: '2026-12-25T00:00:00.000Z',
}

test('slow evidence does not hold back the question and the answer', async () => {
  const store = new InquiryStore()
  const search = deferred<unknown>()
  const done = refreshInquiry(store, 'q', { evidence: true }, api({ search: () => search.promise }))
  await tick()
  assert.ok(store.get('q').inquiry)
  assert.equal(store.get('q').draft?.updatedAt, '1')
  assert.deepEqual(store.get('q').comments, [])
  assert.equal(store.get('q').hits, undefined)
  search.resolve(ok({ hits: ['h'] }))
  await done
  assert.equal(store.get('q').hits?.length, 1)
})

test('one failed part is reported and the others are still shown', async () => {
  const store = new InquiryStore()
  await assert.rejects(
    refreshInquiry(store, 'q', { evidence: true, labelsConfirmed: true }, api({
      search: async () => ({ ok: false, status: 500, message: 'down' }),
    })),
    /down/,
  )
  assert.ok(store.get('q').draft)
  assert.equal(store.get('q').hits, undefined)
})

test('an old read never replaces a confirmed change', async () => {
  const store = new InquiryStore()
  const slow = deferred<unknown>()
  const reading = refreshInquiry(store, 'q', {}, api({ draft: () => slow.promise }))
  store.commit('q', { draft: draft('2', 'approved') as never })
  slow.resolve(ok(draft('1', 'in_review')))
  await reading
  assert.equal(store.get('q').draft?.status, 'approved')
})

test('a comment shows at once, survives failure and is resent under the same id', async () => {
  const store = new InquiryStore()
  await refreshInquiry(store, 'q', {}, api())
  const sent: string[] = []
  let up = false
  const server = api({
    comment: async (input: { commentId: string }) => {
      sent.push(input.commentId)
      if (!up) throw new TypeError('offline')
      return ok({ ...comment, inquiryId: 'q' })
    },
  })
  const first = sendComment(store, 'q', comment, server)
  assert.equal(store.get('q').outbox[0]?.state, 'sending')
  assert.equal(store.hasUnsentComments(), true)
  assert.equal(await first, false)
  assert.equal(store.get('q').outbox[0]?.state, 'failed')
  up = true
  assert.equal(await sendComment(store, 'q', comment, server), true)
  assert.deepEqual(sent, ['c1', 'c1'])
  assert.equal(store.get('q').comments?.length, 1)
  assert.equal(store.hasUnsentComments(), false)
  await sendComment(store, 'q', { ...comment, commentId: 'c2' }, api({
    comment: async () => ({ ok: false, status: 500, message: '' }),
  }))
  discardComment(store, 'q', 'c2')
  assert.equal(store.hasUnsentComments(), false)
})

test('slow work runs once and keeps its error', async () => {
  const store = new InquiryStore()
  const answer = deferred<unknown>()
  const evidence = deferred<unknown>()
  let calls = 0
  const server = api({
    generate: () => {
      calls += 1
      return answer.promise
    },
    draft: async () => ok(draft('5')),
    search: () => evidence.promise,
  })
  const job = { kind: 'generate', actor: 'user:a' } as const
  const running = runInquiryJob(store, 'q', job, server)
  await runInquiryJob(store, 'q', job, server)
  assert.equal(store.get('q').job, 'generate')
  answer.resolve(ok({ draft: draft('5') }))
  await tick()
  assert.equal(store.get('q').draft?.updatedAt, '5')
  assert.equal(store.get('q').job, undefined)
  evidence.resolve(ok({ hits: [] }))
  await running
  assert.equal(calls, 1)
  assert.equal(store.get('q').job, undefined)
  assert.equal(store.get('q').draft?.updatedAt, '5')
  await runInquiryJob(store, 'q', { kind: 'reclassify' }, api({
    reclassify: async () => ({ ok: false, status: 409, message: 'blocked' }),
  }))
  assert.match(String(store.get('q').jobError), /blocked/)
})

test('metrics report median and 95th percentile against the target', () => {
  resetMetrics()
  for (let ms = 1; ms <= 100; ms += 1) recordMetric('commit', ms)
  const commit = summarizeMetrics().find((row) => row.kind === 'commit')
  assert.deepEqual(commit, { kind: 'commit', count: 100, medianMs: 50, p95Ms: 95, targetMs: 1000 })
  resetMetrics()
})

test('reopening soon after does not repeat the slow search', async () => {
  const store = new InquiryStore()
  let searches = 0
  const server = api({
    search: async () => {
      searches += 1
      return ok({ hits: [] })
    },
  })
  await refreshInquiry(store, 'q', { evidence: 'if-old' }, server)
  await refreshInquiry(store, 'q', { evidence: 'if-old' }, server)
  assert.equal(searches, 1)
  store.setLocal('q', { evidenceAt: Date.now() - 61_000 })
  await refreshInquiry(store, 'q', { evidence: 'if-old' }, server)
  await refreshInquiry(store, 'q', { evidence: true }, server)
  assert.equal(searches, 3)
})
