import { InMemoryLessonRepository, type LessonRepository } from "@alterock/domain";
import { applyAnswerDraftMigrations } from "./migrate-answer-draft-schema.js";
import { PostgresLessonRepository } from "./postgres-lesson-repository.js";
import { getSharedPool } from "./shared-pool.js";

export async function createLessonRepository(): Promise<{
  mode: "memory" | "postgres";
  repository: LessonRepository;
}> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    return { mode: "memory", repository: new InMemoryLessonRepository() };
  }
  const pool = getSharedPool(databaseUrl);
  // The table belongs to the answer drafts.
  await applyAnswerDraftMigrations(pool);
  return { mode: "postgres", repository: new PostgresLessonRepository(pool) };
}
