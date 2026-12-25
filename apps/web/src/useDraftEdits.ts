import { useCallback, useEffect, useRef, useState } from 'react'
import { patchEditAnswerDraft, type AnswerDraftView } from './answerDraftClient.ts'
import { inquiryStore } from './inquiryStore.ts'
import { must, RequestFailed } from './inquirySync.ts'
import { applySegmentTexts } from './reviewWorkspaceModel.ts'
import { timeCommit } from './syncMetrics.ts'

const AUTOSAVE_DELAY_MS = 1200

type Edits = {
  /** The server version these edits were typed on. */
  base: AnswerDraftView
  title: string
  texts: string[]
  saved: boolean
}

export type SaveState = 'saving' | 'saved' | 'failed' | undefined

/**
 * Typing changes the screen only. Saving happens in the background after a
 * pause, and never overwrites a version someone else saved meanwhile.
 */
export function useDraftEdits(input: {
  inquiryId: string
  draft: AnswerDraftView | null | undefined
  actor: string
  paused: boolean
  onSaved: () => void
  onError: (error: unknown) => void
}) {
  const { inquiryId, draft, actor, paused, onSaved, onError } = input
  const [edits, setEdits] = useState<Edits | null>(null)
  const [saveState, setSaveState] = useState<SaveState>()
  // Saving reads the newest edits, not the ones from the last drawing.
  const current = useRef<Edits | null>(null)
  const saving = useRef<Promise<unknown> | null>(null)

  const store = useCallback((next: Edits | null) => {
    current.current = next
    setEdits(next)
  }, [])

  // Saved edits step aside as soon as the server holds something newer.
  const shown =
    edits &&
    draft &&
    edits.base.draftId === draft.draftId &&
    !(edits.saved && draft.updatedAt > edits.base.updatedAt)
      ? edits
      : null
  const title = shown?.title ?? draft?.title ?? ''
  const texts = shown?.texts ?? draft?.segments.map((item) => item.text) ?? []
  const dirty = edits !== null && !edits.saved
  const conflict =
    dirty &&
    draft !== undefined &&
    (draft?.draftId !== edits.base.draftId ||
      draft.updatedAt > edits.base.updatedAt)
  // Saving a declined answer turns it back into a draft, so that stays a choice.
  const automatic =
    draft?.status === 'draft' || draft?.status === 'in_review'

  function change(part: { title?: string; texts?: string[] }) {
    if (draft) {
      store({ base: shown?.base ?? draft, title, texts, ...part, saved: false })
    }
  }

  const save = useCallback(async (): Promise<void> => {
    while (saving.current) {
      await saving.current.catch(() => undefined)
    }
    const sent = current.current
    if (!sent || sent.saved) {
      return
    }
    if (sent.texts.some((text) => !text.trim())) {
      throw new RequestFailed({ status: 400, message: 'empty_text' })
    }
    const request = timeCommit(async () =>
      must(
        await patchEditAnswerDraft({
          draftId: sent.base.draftId,
          actor,
          title: sent.title.trim() || sent.base.title,
          segments: applySegmentTexts(sent.base.segments, sent.texts),
          expectedUpdatedAt: sent.base.updatedAt,
        }),
      ),
    )
    saving.current = request
    setSaveState('saving')
    try {
      const { draft: saved } = await request
      const latest = current.current
      if (latest) {
        store({ ...latest, base: saved, saved: latest === sent })
      }
      inquiryStore.commit(inquiryId, { draft: saved })
      setSaveState('saved')
      onSaved()
    } catch (error) {
      setSaveState('failed')
      throw error
    } finally {
      saving.current = null
    }
  }, [actor, inquiryId, onSaved, store])

  useEffect(() => {
    if (
      !edits ||
      edits.saved ||
      !automatic ||
      conflict ||
      paused ||
      edits.texts.some((text) => !text.trim())
    ) {
      return
    }
    const timer = setTimeout(() => {
      save().catch(onError)
    }, AUTOSAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [edits, automatic, conflict, paused, save, onError])

  return {
    title,
    texts,
    dirty,
    conflict,
    automatic,
    saveState,
    change,
    save,
    discard: useCallback(() => {
      store(null)
      setSaveState(undefined)
    }, [store]),
  }
}
