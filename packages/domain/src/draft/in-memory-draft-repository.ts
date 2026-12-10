import type { AnswerDraftRecord, AnswerDraftRepository } from "./types.js";

export class InMemoryAnswerDraftRepository implements AnswerDraftRepository {
  readonly drafts = new Map<string, AnswerDraftRecord>();
  readonly latestByInquiry = new Map<string, string>();

  async getDraft(draftId: string): Promise<AnswerDraftRecord | null> {
    const draft = this.drafts.get(draftId);
    return draft ? this.#clone(draft) : null;
  }

  async getLatestDraftForInquiry(
    inquiryId: string,
  ): Promise<AnswerDraftRecord | null> {
    const id = this.latestByInquiry.get(inquiryId);
    if (!id) {
      return null;
    }
    return this.getDraft(id);
  }

  async createDraft(draft: AnswerDraftRecord): Promise<AnswerDraftRecord> {
    const stored = this.#clone(draft);
    this.drafts.set(stored.draftId, stored);
    this.latestByInquiry.set(stored.inquiryId, stored.draftId);
    return this.#clone(stored);
  }

  async saveDraft(draft: AnswerDraftRecord): Promise<AnswerDraftRecord | null> {
    if (!this.drafts.has(draft.draftId)) {
      return null;
    }
    const stored = this.#clone(draft);
    this.drafts.set(stored.draftId, stored);
    this.latestByInquiry.set(stored.inquiryId, stored.draftId);
    return this.#clone(stored);
  }

  #clone(draft: AnswerDraftRecord): AnswerDraftRecord {
    return {
      ...draft,
      searchCriteriaLabelKeys: [...draft.searchCriteriaLabelKeys],
      segments: draft.segments.map((segment) => ({
        ...segment,
        citationDocumentIds: [...segment.citationDocumentIds],
      })),
    };
  }
}
