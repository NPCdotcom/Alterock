import type { AnswerDraftView } from './answerDraftClient.ts'
import type { AnswerReflectionView } from './answerReflectionClient.ts'
import type { KnowledgeSearchHit } from './knowledgeSearchClient.ts'
import type { InquiryLabelsView } from './labelConfirmClient.ts'
import type { ReviewCommentView, ReviewVerdict } from './reviewCommentClient.ts'
import type { ReviewReason } from './reviewReason.ts'

export type OutgoingComment = {
  commentId: string
  draftId: string
  actor: string
  body: string
  verdict?: ReviewVerdict
  reason?: ReviewReason
  createdAt: string
  state: 'sending' | 'failed'
}

/** Copies of what the server holds. Undefined means "not loaded yet". */
export type ServerParts = {
  inquiry?: InquiryLabelsView
  draft?: AnswerDraftView | null
  comments?: ReviewCommentView[]
  hits?: KnowledgeSearchHit[]
  reflection?: AnswerReflectionView | null
}

export type LocalParts = {
  /** Comments shown at once while the server has not confirmed them. */
  outbox: OutgoingComment[]
  /** Slow work that keeps going when the person opens another inquiry. */
  job?: 'generate' | 'reclassify'
  jobError?: unknown
  /** When the evidence was last searched. */
  evidenceAt?: number
}

export type InquiryEntry = Readonly<ServerParts & LocalParts>

const EMPTY: InquiryEntry = Object.freeze({ outbox: [] })

/**
 * What the screen shows, separate from talking to the database.
 * Lives in memory only, so customer text is not left on the computer.
 */
export class InquiryStore {
  readonly #entries = new Map<string, InquiryEntry>()
  readonly #stamps = new Map<string, number>()
  readonly #listeners = new Set<() => void>()
  #clock = 0

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  get(inquiryId: string): InquiryEntry {
    return this.#entries.get(inquiryId) ?? EMPTY
  }

  /** Take a ticket before reading from the server, then pass it to receive(). */
  ticket(): number {
    return ++this.#clock
  }

  /** Drops answers that were requested before something newer was stored. */
  receive<K extends keyof ServerParts>(
    inquiryId: string,
    ticket: number,
    key: K,
    value: ServerParts[K],
  ): boolean {
    const stamp = `${inquiryId}/${key}`
    if ((this.#stamps.get(stamp) ?? 0) > ticket) {
      return false
    }
    this.#stamps.set(stamp, ticket)
    this.#write(inquiryId, { [key]: value })
    return true
  }

  /** Store a change the server has confirmed. Reads already under way lose. */
  commit(inquiryId: string, parts: ServerParts): void {
    const now = this.ticket()
    for (const key of Object.keys(parts)) {
      this.#stamps.set(`${inquiryId}/${key}`, now)
    }
    this.#write(inquiryId, parts)
  }

  setLocal(inquiryId: string, parts: Partial<LocalParts>): void {
    this.#write(inquiryId, parts)
  }

  hasUnsentComments(): boolean {
    return [...this.#entries.values()].some((entry) => entry.outbox.length > 0)
  }

  #write(inquiryId: string, parts: Partial<InquiryEntry>): void {
    this.#entries.set(inquiryId, { ...this.get(inquiryId), ...parts })
    for (const listener of this.#listeners) {
      listener()
    }
  }
}

export const inquiryStore = new InquiryStore()
