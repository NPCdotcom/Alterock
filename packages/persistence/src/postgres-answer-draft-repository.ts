import type {
  AnswerDraftHistoryKind,
  AnswerDraftHistoryRecord,
  AnswerDraftRecord,
  AnswerDraftRepository,
  AnswerDraftSegment,
  AnswerDraftStatus,
  InquiryReviewSummary,
  ReviewCommentRecord,
  ReviewReason,
  ReviewVerdict,
} from "@alterock/domain";
import type { Pool, PoolClient } from "pg";

type DraftRow = {
  draft_id: string;
  inquiry_id: string;
  tenant_id: string;
  status: AnswerDraftStatus;
  title: string;
  segments: unknown;
  search_criteria_label_keys: unknown;
  created_by: string;
  updated_by: string;
  decided_by: string | null;
  decision_note: string | null;
  decision_reason: ReviewReason | null;
  composer_mode: "mock" | "azure_openai" | null;
  prompt_version: string | null;
  model_deployment: string | null;
  lesson_ids: unknown;
  created_at: Date | string;
  updated_at: Date | string;
};

type HistoryRow = {
  record_id: string;
  kind: AnswerDraftHistoryKind;
  actor: string;
  draft: unknown;
  recorded_at: Date | string;
};

type CommentRow = {
  comment_id: string;
  inquiry_id: string;
  draft_id: string;
  tenant_id: string;
  actor: string;
  verdict: ReviewVerdict | null;
  reason: ReviewReason | null;
  body: string;
  created_at: Date | string;
};

function mapComment(row: CommentRow): ReviewCommentRecord {
  return {
    commentId: row.comment_id,
    inquiryId: row.inquiry_id,
    draftId: row.draft_id,
    tenantId: row.tenant_id,
    actor: row.actor,
    verdict: row.verdict ?? undefined,
    ...(row.reason && { reason: row.reason }),
    body: row.body,
    createdAt: toIso(row.created_at),
  };
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function parseStringArray(value: unknown): string[] {
  const raw = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  return Array.isArray(raw) ? raw.map(String) : [];
}

function parseSegments(value: unknown): AnswerDraftSegment[] {
  const raw = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.map((item) => {
    const segment = item as Partial<AnswerDraftSegment>;
    return {
      segmentId: String(segment.segmentId ?? ""),
      kind: (segment.kind as AnswerDraftSegment["kind"]) ?? "inference",
      text: String(segment.text ?? ""),
      citationDocumentIds: Array.isArray(segment.citationDocumentIds)
        ? segment.citationDocumentIds.map(String)
        : [],
    };
  });
}

function mapHistory(row: HistoryRow): AnswerDraftHistoryRecord {
  return {
    recordId: row.record_id,
    kind: row.kind,
    actor: row.actor,
    recordedAt: toIso(row.recorded_at),
    draft: (typeof row.draft === "string"
      ? JSON.parse(row.draft)
      : row.draft) as AnswerDraftRecord,
  };
}

function mapDraft(row: DraftRow): AnswerDraftRecord {
  return {
    draftId: row.draft_id,
    inquiryId: row.inquiry_id,
    tenantId: row.tenant_id,
    status: row.status,
    title: row.title,
    segments: parseSegments(row.segments),
    searchCriteriaLabelKeys: parseStringArray(row.search_criteria_label_keys),
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    decidedBy: row.decided_by ?? undefined,
    decisionNote: row.decision_note ?? undefined,
    decisionReason: row.decision_reason ?? undefined,
    composerMode: row.composer_mode ?? undefined,
    promptVersion: row.prompt_version ?? undefined,
    modelDeployment: row.model_deployment ?? undefined,
    ...(row.lesson_ids ? { lessonIds: parseStringArray(row.lesson_ids) } : {}),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export class PostgresAnswerDraftRepository implements AnswerDraftRepository {
  constructor(private readonly pool: Pool) {}

  async getDraft(draftId: string): Promise<AnswerDraftRecord | null> {
    const result = await this.pool.query<DraftRow>(
      `SELECT * FROM answer_drafts WHERE draft_id = $1`,
      [draftId],
    );
    return result.rows[0] ? mapDraft(result.rows[0]) : null;
  }

  async getLatestDraftForInquiry(
    inquiryId: string,
  ): Promise<AnswerDraftRecord | null> {
    const result = await this.pool.query<DraftRow>(
      `SELECT *
       FROM answer_drafts
       WHERE inquiry_id = $1
       ORDER BY updated_at DESC
       LIMIT 1`,
      [inquiryId],
    );
    return result.rows[0] ? mapDraft(result.rows[0]) : null;
  }

  async createDraft(
    draft: AnswerDraftRecord,
    history: AnswerDraftHistoryRecord[] = [],
  ): Promise<AnswerDraftRecord> {
    return this.#withHistory(history, (client) =>
      this.#insertDraft(client, draft),
    );
  }

  async #insertDraft(
    client: Pool | PoolClient,
    draft: AnswerDraftRecord,
  ): Promise<AnswerDraftRecord> {
    const result = await client.query<DraftRow>(
      `INSERT INTO answer_drafts (
         draft_id, inquiry_id, tenant_id, status, title, segments,
         search_criteria_label_keys, created_by, updated_by, decided_by,
         decision_note, composer_mode, prompt_version, model_deployment,
         created_at, updated_at, lesson_ids
       ) VALUES (
         $1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10,$11,$12,$13,$14,
         $15::timestamptz,$16::timestamptz,$17::jsonb
       )
       RETURNING *`,
      [
        draft.draftId,
        draft.inquiryId,
        draft.tenantId,
        draft.status,
        draft.title,
        JSON.stringify(draft.segments),
        JSON.stringify(draft.searchCriteriaLabelKeys),
        draft.createdBy,
        draft.updatedBy,
        draft.decidedBy ?? null,
        draft.decisionNote ?? null,
        draft.composerMode ?? null,
        draft.promptVersion ?? null,
        draft.modelDeployment ?? null,
        draft.createdAt,
        draft.updatedAt,
        draft.lessonIds ? JSON.stringify(draft.lessonIds) : null,
      ],
    );
    return mapDraft(result.rows[0]!);
  }

  async saveDraft(
    draft: AnswerDraftRecord,
    options?: {
      expectedUpdatedAt?: string;
      history?: AnswerDraftHistoryRecord[];
    },
  ): Promise<AnswerDraftRecord | null> {
    return this.#withHistory(options?.history ?? [], (client) =>
      this.#updateDraft(client, draft, options?.expectedUpdatedAt),
    );
  }

  /** Writes the history only when the draft was written, in one transaction. */
  async #withHistory<T extends AnswerDraftRecord | null>(
    history: AnswerDraftHistoryRecord[],
    write: (client: Pool | PoolClient) => Promise<T>,
  ): Promise<T> {
    if (history.length === 0) {
      return write(this.pool);
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const saved = await write(client);
      if (saved) {
        for (const [seq, record] of history.entries()) {
          await client.query(
            `INSERT INTO answer_draft_history (
               record_id, tenant_id, inquiry_id, draft_id, seq, kind, actor,
               draft, recorded_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::timestamptz)`,
            [
              record.recordId,
              record.draft.tenantId,
              record.draft.inquiryId,
              record.draft.draftId,
              seq,
              record.kind,
              record.actor,
              JSON.stringify(record.draft),
              record.recordedAt,
            ],
          );
        }
      }
      await client.query("COMMIT");
      return saved;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async listDraftHistory(
    inquiryId: string,
  ): Promise<AnswerDraftHistoryRecord[]> {
    const result = await this.pool.query<HistoryRow>(
      `SELECT record_id, kind, actor, draft, recorded_at
       FROM answer_draft_history
       WHERE inquiry_id = $1
       ORDER BY recorded_at, seq`,
      [inquiryId],
    );
    return result.rows.map(mapHistory);
  }

  async listAllHistory(): Promise<AnswerDraftHistoryRecord[]> {
    const result = await this.pool.query<HistoryRow>(
      `SELECT record_id, kind, actor, draft, recorded_at
       FROM answer_draft_history
       ORDER BY recorded_at, seq`,
    );
    return result.rows.map(mapHistory);
  }

  async listAllReviewComments(): Promise<ReviewCommentRecord[]> {
    const result = await this.pool.query<CommentRow>(
      `SELECT * FROM answer_review_comments ORDER BY created_at`,
    );
    return result.rows.map(mapComment);
  }

  async #updateDraft(
    client: Pool | PoolClient,
    draft: AnswerDraftRecord,
    expectedUpdatedAt?: string,
  ): Promise<AnswerDraftRecord | null> {
    const result = await client.query<DraftRow>(
      `UPDATE answer_drafts
       SET status = $2,
           title = $3,
           segments = $4::jsonb,
           search_criteria_label_keys = $5::jsonb,
           updated_by = $6,
           decided_by = $7,
           decision_note = $8,
           composer_mode = $9,
           prompt_version = $10,
           model_deployment = $11,
           updated_at = $12::timestamptz,
           decision_reason = $14,
           lesson_ids = $15::jsonb
       WHERE draft_id = $1
         AND ($13::timestamptz IS NULL OR updated_at = $13::timestamptz)
       RETURNING *`,
      [
        draft.draftId,
        draft.status,
        draft.title,
        JSON.stringify(draft.segments),
        JSON.stringify(draft.searchCriteriaLabelKeys),
        draft.updatedBy,
        draft.decidedBy ?? null,
        draft.decisionNote ?? null,
        draft.composerMode ?? null,
        draft.promptVersion ?? null,
        draft.modelDeployment ?? null,
        draft.updatedAt,
        expectedUpdatedAt ?? null,
        draft.decisionReason ?? null,
        draft.lessonIds ? JSON.stringify(draft.lessonIds) : null,
      ],
    );
    return result.rows[0] ? mapDraft(result.rows[0]) : null;
  }

  async addReviewComment(
    comment: ReviewCommentRecord,
  ): Promise<ReviewCommentRecord> {
    await this.pool.query(
      `INSERT INTO answer_review_comments (
         comment_id, inquiry_id, draft_id, tenant_id, actor, verdict, body, created_at,
         reason
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz,$9)
       ON CONFLICT (comment_id) DO NOTHING`,
      [
        comment.commentId,
        comment.inquiryId,
        comment.draftId,
        comment.tenantId,
        comment.actor,
        comment.verdict ?? null,
        comment.body,
        comment.createdAt,
        comment.reason ?? null,
      ],
    );
    const result = await this.pool.query<CommentRow>(
      `SELECT * FROM answer_review_comments WHERE comment_id = $1`,
      [comment.commentId],
    );
    return mapComment(result.rows[0]!);
  }

  async listReviewComments(inquiryId: string): Promise<ReviewCommentRecord[]> {
    const result = await this.pool.query<CommentRow>(
      `SELECT * FROM answer_review_comments
       WHERE inquiry_id = $1
       ORDER BY created_at`,
      [inquiryId],
    );
    return result.rows.map(mapComment);
  }

  async listReviewSummaries(
    inquiryIds: string[],
  ): Promise<Map<string, InquiryReviewSummary>> {
    const summaries = new Map<string, InquiryReviewSummary>(
      inquiryIds.map((inquiryId) => [inquiryId, { commentCount: 0 }]),
    );
    if (inquiryIds.length === 0) {
      return summaries;
    }
    const [drafts, comments] = await Promise.all([
      this.pool.query<DraftRow>(
        `SELECT * FROM answer_drafts
         WHERE inquiry_id = ANY($1::uuid[])
         ORDER BY updated_at`,
        [inquiryIds],
      ),
      this.pool.query<{ inquiry_id: string; total: string | number }>(
        `SELECT inquiry_id, COUNT(*) AS total
         FROM answer_review_comments
         WHERE inquiry_id = ANY($1::uuid[])
         GROUP BY inquiry_id`,
        [inquiryIds],
      ),
    ]);
    // Oldest first, so the latest draft wins.
    for (const row of drafts.rows) {
      summaries.get(row.inquiry_id)!.draft = mapDraft(row);
    }
    for (const row of comments.rows) {
      summaries.get(row.inquiry_id)!.commentCount = Number(row.total);
    }
    return summaries;
  }
}
