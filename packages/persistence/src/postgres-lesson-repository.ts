import type {
  AddedLesson,
  LessonDecision,
  LessonRepository,
  LessonStatus,
  LessonTest,
} from "@alterock/domain";
import type { Pool } from "pg";

type DecisionRow = {
  decision_id: string;
  tenant_id: string;
  lesson_id: string;
  seq: number;
  status: LessonStatus;
  actor: string;
  decided_at: Date | string;
};

type LessonRow = {
  tenant_id: string;
  lesson_id: string;
  situation: AddedLesson["situation"];
  title: string;
  text: string;
  source: AddedLesson["source"];
  test: LessonTest | string | null;
  created_by: string;
  created_at: Date | string;
};

const UNIQUE_VIOLATION = "23505";

export class PostgresLessonRepository implements LessonRepository {
  constructor(private readonly pool: Pool) {}

  async listDecisions(tenantId: string): Promise<LessonDecision[]> {
    const result = await this.pool.query<DecisionRow>(
      `SELECT * FROM answer_lesson_decisions
       WHERE tenant_id = $1
       ORDER BY seq DESC`,
      [tenantId],
    );
    return result.rows.map((row) => ({
      decisionId: row.decision_id,
      tenantId: row.tenant_id,
      lessonId: row.lesson_id,
      status: row.status,
      actor: row.actor,
      decidedAt: new Date(row.decided_at).toISOString(),
    }));
  }

  async addDecision(
    decision: LessonDecision,
    previousId: string | undefined,
  ): Promise<boolean> {
    const latest = (
      await this.pool.query<DecisionRow>(
        `SELECT * FROM answer_lesson_decisions
         WHERE tenant_id = $1 AND lesson_id = $2
         ORDER BY seq DESC
         LIMIT 1`,
        [decision.tenantId, decision.lessonId],
      )
    ).rows[0];
    if (latest?.decision_id !== previousId) return false;
    try {
      await this.pool.query(
        `INSERT INTO answer_lesson_decisions (
           decision_id, tenant_id, lesson_id, seq, status, actor, decided_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7::timestamptz)`,
        [
          decision.decisionId,
          decision.tenantId,
          decision.lessonId,
          (latest?.seq ?? 0) + 1,
          decision.status,
          decision.actor,
          decision.decidedAt,
        ],
      );
      return true;
    } catch (error) {
      // Someone decided between the two queries.
      if ((error as { code?: string }).code === UNIQUE_VIOLATION) return false;
      throw error;
    }
  }

  async listAdded(tenantId: string): Promise<AddedLesson[]> {
    const result = await this.pool.query<LessonRow>(
      `SELECT * FROM answer_lessons
       WHERE tenant_id = $1
       ORDER BY created_at, lesson_id`,
      [tenantId],
    );
    return result.rows.map((row) => ({
      lessonId: row.lesson_id,
      situation: row.situation,
      title: row.title,
      text: row.text,
      tenantId: row.tenant_id,
      source: row.source,
      createdBy: row.created_by,
      createdAt: new Date(row.created_at).toISOString(),
      ...(row.test && {
        test: (typeof row.test === "string"
          ? JSON.parse(row.test)
          : row.test) as LessonTest,
      }),
    }));
  }

  async addLesson(lesson: AddedLesson): Promise<boolean> {
    try {
      await this.pool.query(
        `INSERT INTO answer_lessons (
           tenant_id, lesson_id, situation, title, text, source, created_by, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz)`,
        [
          lesson.tenantId,
          lesson.lessonId,
          lesson.situation,
          lesson.title,
          lesson.text,
          lesson.source,
          lesson.createdBy,
          lesson.createdAt,
        ],
      );
      return true;
    } catch (error) {
      if ((error as { code?: string }).code === UNIQUE_VIOLATION) return false;
      throw error;
    }
  }

  async saveTest(
    tenantId: string,
    lessonId: string,
    test: LessonTest,
  ): Promise<void> {
    await this.pool.query(
      `UPDATE answer_lessons SET test = $3::jsonb
       WHERE tenant_id = $1 AND lesson_id = $2`,
      [tenantId, lessonId, JSON.stringify(test)],
    );
  }
}
