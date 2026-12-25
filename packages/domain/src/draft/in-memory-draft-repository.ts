import type {
  AnswerDraftRecord,
  AnswerDraftRepository,
  InquiryReviewSummary,
  ReviewCommentRecord,
} from "./types.js";

export class InMemoryAnswerDraftRepository implements AnswerDraftRepository {
  readonly drafts = new Map<string, AnswerDraftRecord>();
  readonly latestByInquiry = new Map<string, string>();
  readonly comments = new Map<string, ReviewCommentRecord>();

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

  async saveDraft(
    draft: AnswerDraftRecord,
    options?: { expectedUpdatedAt?: string },
  ): Promise<AnswerDraftRecord | null> {
    const current = this.drafts.get(draft.draftId);
    if (
      !current ||
      (options?.expectedUpdatedAt &&
        current.updatedAt !== options.expectedUpdatedAt)
    ) {
      return null;
    }
    const stored = this.#clone(draft);
    this.drafts.set(stored.draftId, stored);
    this.latestByInquiry.set(stored.inquiryId, stored.draftId);
    return this.#clone(stored);
  }

  async addReviewComment(
    comment: ReviewCommentRecord,
  ): Promise<ReviewCommentRecord> {
    const existing = this.comments.get(comment.commentId);
    if (!existing) {
      this.comments.set(comment.commentId, { ...comment });
    }
    return { ...(existing ?? comment) };
  }

  async listReviewComments(inquiryId: string): Promise<ReviewCommentRecord[]> {
    return [...this.comments.values()]
      .filter((comment) => comment.inquiryId === inquiryId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((comment) => ({ ...comment }));
  }

  async listReviewSummaries(
    inquiryIds: string[],
  ): Promise<Map<string, InquiryReviewSummary>> {
    const summaries = new Map<string, InquiryReviewSummary>();
    for (const inquiryId of inquiryIds) {
      summaries.set(inquiryId, {
        draft: (await this.getLatestDraftForInquiry(inquiryId)) ?? undefined,
        commentCount: (await this.listReviewComments(inquiryId)).length,
      });
    }
    return summaries;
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
