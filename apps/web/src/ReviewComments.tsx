import { useState } from 'react'
import { Avatar } from './Avatar.tsx'
import { Icon } from './Icon.tsx'
import { t } from './i18n.ts'
import type { OutgoingComment } from './inquiryStore.ts'
import type { ReviewCommentView, ReviewVerdict } from './reviewCommentClient.ts'
import { ReasonSelect } from './ReasonSelect.tsx'
import { reasonLabel, type ReviewReason } from './reviewReason.ts'
import { actorName, formatWhen } from './reviewWorkspaceModel.ts'
import type { Locale } from './uiPreferences.ts'

const VERDICTS = [
  { value: 'good', icon: 'up', label: 'verdictGood' },
  { value: 'needs_fix', icon: 'pen', label: 'verdictFix' },
] as const

export function ReviewComments({
  comments,
  outbox,
  actor,
  draftId,
  locale,
  onPost,
  onDiscard,
}: {
  comments: ReviewCommentView[] | undefined
  outbox: OutgoingComment[]
  actor: string
  draftId: string | undefined
  locale: Locale
  onPost: (comment: Omit<OutgoingComment, 'state'>) => void
  onDiscard: (commentId: string) => void
}) {
  const [body, setBody] = useState('')
  const [verdict, setVerdict] = useState<ReviewVerdict | undefined>()
  const [reason, setReason] = useState<ReviewReason | undefined>()
  const canPost = draftId !== undefined && comments !== undefined
  const saved = new Set(comments?.map((comment) => comment.commentId))
  const items: (ReviewCommentView & Partial<OutgoingComment>)[] = [
    ...(comments ?? []),
    ...outbox
      .filter((comment) => !saved.has(comment.commentId))
      .map((comment) => ({ ...comment, inquiryId: '' })),
  ]

  function send() {
    if (!draftId) {
      return
    }
    onPost({
      commentId: crypto.randomUUID(),
      draftId,
      actor,
      body: body.trim(),
      verdict,
      reason: verdict === 'needs_fix' ? reason : undefined,
      createdAt: new Date().toISOString(),
    })
    setBody('')
    setVerdict(undefined)
    setReason(undefined)
  }

  return (
    <section>
      <h3>
        <Icon name="chat" />
        {t(locale, 'commentsTitle')}
      </h3>
      <ul className="comments">
        {items.map((comment) => (
          <li
            key={comment.commentId}
            className={comment.state ? `is-${comment.state}` : undefined}
          >
            <Avatar actor={comment.actor} mine={comment.actor === actor} />
            <div className="comments__say">
              <p className="comments__who">
                {comment.actor === actor
                  ? t(locale, 'you')
                  : actorName(comment.actor)}
                <time dateTime={comment.createdAt}>
                  {formatWhen(comment.createdAt, locale)}
                </time>
                {VERDICTS.filter((item) => item.value === comment.verdict).map(
                  (item) => (
                    <span
                      key={item.value}
                      className={`verdict verdict--${item.value}`}
                    >
                      <Icon name={item.icon} />
                      {t(locale, item.label)}
                    </span>
                  ),
                )}
                {comment.reason ? (
                  <span>{t(locale, reasonLabel(comment.reason))}</span>
                ) : null}
              </p>
              {comment.body ? (
                <p className="comments__body">{comment.body}</p>
              ) : null}
              {comment.state === 'sending' ? (
                <p className="quiet" role="status">
                  {t(locale, 'commentSending')}
                </p>
              ) : null}
              {comment.state === 'failed' ? (
                <p className="comments__failed" role="alert">
                  {t(locale, 'commentFailed')}
                  <button
                    type="button"
                    className="button button--plain"
                    onClick={() => {
                      const {
                        commentId,
                        draftId,
                        actor,
                        body,
                        verdict,
                        reason,
                        createdAt,
                      } = comment
                      onPost({
                        commentId,
                        draftId,
                        actor,
                        body,
                        verdict,
                        reason,
                        createdAt,
                      })
                    }}
                  >
                    {t(locale, 'commentResend')}
                  </button>
                  <button
                    type="button"
                    className="button button--plain"
                    onClick={() => onDiscard(comment.commentId)}
                  >
                    {t(locale, 'commentDiscard')}
                  </button>
                </p>
              ) : null}
            </div>
          </li>
        ))}
        {canPost ? (
          <li>
            <Avatar actor={actor} mine />
            <form
              className="comments__say"
              onSubmit={(event) => {
                event.preventDefault()
                send()
              }}
            >
              <div className="grow grow--box" data-value={body}>
                <textarea
                  rows={1}
                  maxLength={4000}
                  value={body}
                  aria-label={t(locale, 'commentsTitle')}
                  placeholder={t(locale, 'commentPlaceholder')}
                  onChange={(event) => setBody(event.target.value)}
                />
              </div>
              <div className="comments__actions">
                {VERDICTS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={`verdict-button verdict--${item.value}`}
                    aria-pressed={verdict === item.value}
                    onClick={() =>
                      setVerdict(verdict === item.value ? undefined : item.value)
                    }
                  >
                    <Icon name={item.icon} />
                    {t(locale, item.label)}
                  </button>
                ))}
                {verdict === 'needs_fix' ? (
                  <ReasonSelect
                    value={reason}
                    locale={locale}
                    onChange={setReason}
                  />
                ) : null}
                <button
                  type="submit"
                  className="send"
                  disabled={!body.trim() && !verdict}
                  title={t(locale, 'commentSend')}
                  aria-label={t(locale, 'commentSend')}
                >
                  <Icon name="send" />
                </button>
              </div>
            </form>
          </li>
        ) : null}
      </ul>
      {items.length === 0 ? (
        <p className="quiet">
          {t(
            locale,
            comments === undefined
              ? 'detailLoading'
              : canPost
                ? 'commentNone'
                : 'commentNeedAnswer',
          )}
        </p>
      ) : null}
    </section>
  )
}
