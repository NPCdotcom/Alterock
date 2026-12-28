import { useRef, useState } from 'react'
import type { AnswerDraftView } from './answerDraftClient.ts'
import type { AnswerReflectionView } from './answerReflectionClient.ts'
import { Avatar } from './Avatar.tsx'
import { Icon } from './Icon.tsx'
import { t } from './i18n.ts'
import { actorName, formatWhen } from './reviewWorkspaceModel.ts'
import { ReasonSelect } from './ReasonSelect.tsx'
import type { ReviewReason } from './reviewReason.ts'
import type { Locale } from './uiPreferences.ts'
import type { SaveState } from './useDraftEdits.ts'

export function DecisionBar({
  draft,
  reflection,
  issueKey,
  actor,
  canApprove,
  replyMode,
  dirty,
  conflict,
  manualSave,
  saveState,
  busy,
  locale,
  onSave,
  onRegenerate,
  onSubmit,
  onDecide,
  onUndo,
  onReply,
}: {
  draft: AnswerDraftView
  /** Undefined until it is known whether a reply was sent. */
  reflection: AnswerReflectionView | null | undefined
  issueKey: string
  actor: string
  canApprove: boolean
  replyMode: 'mock' | 'live'
  dirty: boolean
  conflict: boolean
  /** Saving waits for the person: declined answers, or a failed autosave. */
  manualSave: boolean
  saveState: SaveState
  busy: boolean
  locale: Locale
  onSave: () => void
  onRegenerate: () => void
  onSubmit: () => void
  onDecide: (
    decision: 'approve' | 'reject',
    note?: string,
    reason?: ReviewReason,
  ) => void
  onUndo: () => void
  onReply: () => void
}) {
  const [declining, setDeclining] = useState(false)
  const [note, setNote] = useState('')
  const [reason, setReason] = useState<ReviewReason | undefined>()
  const dialog = useRef<HTMLDialogElement>(null)
  const { status } = draft
  const editable = status !== 'approved'
  const decided = status === 'approved' || status === 'rejected'
  const mine = draft.decidedBy === actor
  const replied = reflection?.status === 'succeeded'
  const repliedToMock = reflection?.externalCommentId?.startsWith('mock-')

  return (
    <footer className="bar">
      {declining && status === 'in_review' ? (
        <form
          className="bar__decline"
          onSubmit={(event) => {
            event.preventDefault()
            setDeclining(false)
            onDecide('reject', note.trim() || undefined, reason)
          }}
        >
          <ReasonSelect value={reason} locale={locale} onChange={setReason} />
          <input
            autoFocus
            value={note}
            aria-label={t(locale, 'decideNgReason')}
            placeholder={t(locale, 'decideNgReason')}
            onChange={(event) => setNote(event.target.value)}
          />
          <button
            type="button"
            className="button button--plain"
            onClick={() => setDeclining(false)}
          >
            {t(locale, 'cancel')}
          </button>
          <button type="submit" className="button button--no" disabled={busy}>
            {t(locale, 'decideNgSubmit')}
          </button>
        </form>
      ) : (
        <>
          <div className="bar__status">
            {decided && draft.decidedBy ? (
              <span className="bar__by">
                <Avatar actor={draft.decidedBy} mine={mine} />
                {mine ? t(locale, 'you') : actorName(draft.decidedBy)}
                <time dateTime={draft.updatedAt}>
                  {formatWhen(draft.updatedAt, locale)}
                </time>
              </span>
            ) : null}
            {decided && mine && reflection === null ? (
              <button
                type="button"
                className="button button--plain"
                disabled={busy || dirty}
                onClick={onUndo}
              >
                <Icon name="undo" />
                {t(locale, 'undo')}
              </button>
            ) : null}
            {busy ? (
              <span className="quiet" role="status">
                {t(locale, 'working')}
              </span>
            ) : dirty && manualSave && !conflict ? (
              <button
                type="button"
                className="button button--plain bar__save"
                disabled={busy}
                title={t(locale, 'answerUnsaved')}
                onClick={onSave}
              >
                {t(locale, 'answerSave')}
              </button>
            ) : editable && !conflict && (dirty || saveState === 'saved') ? (
              <span className="quiet" role="status">
                {t(locale, dirty ? 'answerSaving' : 'answerSaved')}
              </span>
            ) : null}
            {status === 'in_review' && !canApprove ? (
              <span className="quiet">{t(locale, 'decideNeedApprover')}</span>
            ) : null}
          </div>

          {status === 'draft' || status === 'rejected' ? (
            <>
              <button
                type="button"
                className="button button--plain"
                disabled={busy}
                onClick={onRegenerate}
              >
                {t(locale, 'answerRegenerate')}
              </button>
              <button
                type="button"
                className="button button--primary"
                disabled={busy || conflict}
                onClick={onSubmit}
              >
                {t(locale, 'answerSubmit')}
              </button>
            </>
          ) : null}
          {status === 'in_review' ? (
            <>
              <button
                type="button"
                className="button button--no"
                disabled={busy || conflict}
                onClick={() => setDeclining(true)}
              >
                <Icon name="x" />
                {t(locale, 'decideNg')}
              </button>
              <button
                type="button"
                className="button button--yes"
                disabled={busy || conflict || !canApprove}
                onClick={() => onDecide('approve')}
              >
                <Icon name="check" />
                {t(locale, 'decideOk')}
              </button>
            </>
          ) : null}
          {status === 'approved' ? (
            <>
              {reflection === undefined ? null : replied ? (
                <span className="bar__replied">
                  <Icon name={repliedToMock ? 'alert' : 'ok'} />
                  {t(locale, repliedToMock ? 'replyDoneTest' : 'replyDone')}
                </span>
              ) : (
                <>
                  {reflection ? (
                    <span className="bar__failed">
                      <Icon name="alert" />
                      {t(locale, 'replyFailed')}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    className="button button--primary"
                    disabled={busy || !canApprove}
                    onClick={() => dialog.current?.showModal()}
                  >
                    <Icon name="send" />
                    {t(
                      locale,
                      replyMode === 'mock' ? 'replySendTest' : 'replySend',
                    )}
                  </button>
                </>
              )}
              <dialog ref={dialog} className="confirm">
                <h2>{t(locale, 'replyConfirmTitle', { issue: issueKey })}</h2>
                <p>
                  {t(
                    locale,
                    replyMode === 'mock'
                      ? 'replyConfirmTest'
                      : 'replyConfirmLive',
                  )}
                </p>
                <div className="confirm__actions">
                  <button
                    type="button"
                    className="button button--plain"
                    onClick={() => dialog.current?.close()}
                  >
                    {t(locale, 'cancel')}
                  </button>
                  <button
                    type="button"
                    className="button button--primary"
                    onClick={() => {
                      dialog.current?.close()
                      onReply()
                    }}
                  >
                    {t(
                      locale,
                      replyMode === 'mock' ? 'replySendTest' : 'replySend',
                    )}
                  </button>
                </div>
              </dialog>
            </>
          ) : null}
        </>
      )}
    </footer>
  )
}
