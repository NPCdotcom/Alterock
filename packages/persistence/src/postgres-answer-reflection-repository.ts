import type {
  AnswerReflectionRecord,
  AnswerReflectionRepository,
  AnswerReflectionStatus,
  AnswerReflectionTarget,
} from "@alterock/domain";
import type { Pool } from "pg";

type ReflectionRow = {
  reflection_id: string;
  natural_key: string;
  draft_id: string;
  inquiry_id: string;
  tenant_id: string;
  target: AnswerReflectionTarget;
  status: AnswerReflectionStatus;
  body: string;
  actor: string;
  external_comment_id: string | null;
  last_error: string | null;
  attempt_count: number;
  created_at: Date | string;
  updated_at: Date | string;
};

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function mapReflection(row: ReflectionRow): AnswerReflectionRecord {
  return {
    reflectionId: row.reflection_id,
    naturalKey: row.natural_key,
    draftId: row.draft_id,
    inquiryId: row.inquiry_id,
    tenantId: row.tenant_id,
    target: row.target,
    status: row.status,
    body: row.body,
    actor: row.actor,
    externalCommentId: row.external_comment_id ?? undefined,
    lastError: row.last_error ?? undefined,
    attemptCount: Number(row.attempt_count),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export class PostgresAnswerReflectionRepository
  implements AnswerReflectionRepository
{
  constructor(private readonly pool: Pool) {}

  async getByNaturalKey(
    naturalKey: string,
  ): Promise<AnswerReflectionRecord | null> {
    const result = await this.pool.query<ReflectionRow>(
      `SELECT * FROM answer_reflections WHERE natural_key = $1`,
      [naturalKey],
    );
    return result.rows[0] ? mapReflection(result.rows[0]) : null;
  }

  async getLatestForDraft(
    draftId: string,
    target?: AnswerReflectionTarget,
  ): Promise<AnswerReflectionRecord | null> {
    if (target) {
      const result = await this.pool.query<ReflectionRow>(
        `SELECT *
         FROM answer_reflections
         WHERE draft_id = $1 AND target = $2
         ORDER BY updated_at DESC
         LIMIT 1`,
        [draftId, target],
      );
      return result.rows[0] ? mapReflection(result.rows[0]) : null;
    }
    const result = await this.pool.query<ReflectionRow>(
      `SELECT *
       FROM answer_reflections
       WHERE draft_id = $1
       ORDER BY updated_at DESC
       LIMIT 1`,
      [draftId],
    );
    return result.rows[0] ? mapReflection(result.rows[0]) : null;
  }

  async createReflection(
    reflection: AnswerReflectionRecord,
  ): Promise<AnswerReflectionRecord> {
    const result = await this.pool.query<ReflectionRow>(
      `INSERT INTO answer_reflections (
         reflection_id, natural_key, draft_id, inquiry_id, tenant_id, target,
         status, body, actor, external_comment_id, last_error, attempt_count,
         created_at, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, $10, $11, $12,
         $13::timestamptz, $14::timestamptz
       )
       RETURNING *`,
      [
        reflection.reflectionId,
        reflection.naturalKey,
        reflection.draftId,
        reflection.inquiryId,
        reflection.tenantId,
        reflection.target,
        reflection.status,
        reflection.body,
        reflection.actor,
        reflection.externalCommentId ?? null,
        reflection.lastError ?? null,
        reflection.attemptCount,
        reflection.createdAt,
        reflection.updatedAt,
      ],
    );
    return mapReflection(result.rows[0]!);
  }

  async saveReflection(
    reflection: AnswerReflectionRecord,
  ): Promise<AnswerReflectionRecord | null> {
    const result = await this.pool.query<ReflectionRow>(
      `UPDATE answer_reflections
       SET status = $2,
           body = $3,
           actor = $4,
           external_comment_id = $5,
           last_error = $6,
           attempt_count = $7,
           updated_at = $8::timestamptz
       WHERE reflection_id = $1
       RETURNING *`,
      [
        reflection.reflectionId,
        reflection.status,
        reflection.body,
        reflection.actor,
        reflection.externalCommentId ?? null,
        reflection.lastError ?? null,
        reflection.attemptCount,
        reflection.updatedAt,
      ],
    );
    return result.rows[0] ? mapReflection(result.rows[0]) : null;
  }
}
