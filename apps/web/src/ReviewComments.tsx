import { useState } from 'react'
import { Avatar } from './Avatar.tsx'
import { Icon } from './Icon.tsx'
import { t } from './i18n.ts'
import type { ReviewCommentView, ReviewVerdict } from './reviewCommentClient.ts'
import { actorName, formatWhen } from './reviewWorkspaceModel.ts'
import type { Locale } from './uiPreferences.ts'

const VERDICTS = [
  { value: 'good', icon: 'up', label: 'verdictGood' },
  { value: 'needs_fix', icon: 'pen', label: 'verdictFix' },
] as const

export function ReviewComments({
  comments,
  actor,
  canPost,
  busy,
  locale,
  onPost,
}: {
  comments: ReviewCommentView[]
  actor: string
  canPost: boolean
  busy: boolean
  locale: Locale
  onPost: (input: {
    commentId: string
    body: string
    verdict?: ReviewVerdict
  }) => Promise<boolean>
}) {
  const [body, setBody] = useState('')
  const [verdict, setVerdict] = useState<ReviewVerdict | undefined>()
  // Kept until the post succeeds, so pressing send again cannot post twice.
  const [commentId, setCommentId] = useState(() => crypto.randomUUID())

  async function send() {
    if (await onPost({ commentId, body: body.trim(), verdict })) {
      setBody('')
      setVerdict(undefined)
      setCommentId(crypto.randomUUID())
    }
  }

  return (
    <section>
      <h3>
        <Icon name="chat" />
        {t(locale, 'commentsTitle')}
      </h3>
      <ul className="comments">
        {comments.map((comment) => (
          <li key={comment.commentId}>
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
              </p>
              {comment.body ? (
                <p className="comments__body">{comment.body}</p>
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
                void send()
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
                <button
                  type="submit"
                  className="send"
                  disabled={busy || (!body.trim() && !verdict)}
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
      {comments.length === 0 ? (
        <p className="quiet">
          {t(locale, canPost ? 'commentNone' : 'commentNeedAnswer')}
        </p>
      ) : null}
    </section>
  )
}
