export type AnswerReflectionStatus = "succeeded" | "failed";

export type AnswerReflectionTarget = "backlog" | "github";

export type AnswerReflectionRecord = {
  reflectionId: string;
  naturalKey: string;
  draftId: string;
  inquiryId: string;
  tenantId: string;
  target: AnswerReflectionTarget;
  status: AnswerReflectionStatus;
  body: string;
  actor: string;
  externalCommentId?: string;
  lastError?: string;
  attemptCount: number;
  createdAt: string;
  updatedAt: string;
};

export type AnswerReflectionRepository = {
  getByNaturalKey(naturalKey: string): Promise<AnswerReflectionRecord | null>;
  getLatestForDraft(
    draftId: string,
    target?: AnswerReflectionTarget,
  ): Promise<AnswerReflectionRecord | null>;
  createReflection(
    reflection: AnswerReflectionRecord,
  ): Promise<AnswerReflectionRecord>;
  saveReflection(
    reflection: AnswerReflectionRecord,
  ): Promise<AnswerReflectionRecord | null>;
};

export type BacklogAnswerReflector = {
  reflectAnswer(input: {
    tenantId: string;
    spaceKey: string;
    projectKey: string;
    issueKey: string;
    body: string;
    idempotencyKey: string;
  }): Promise<{ externalCommentId: string }>;
};

export type GitHubAnswerReflector = {
  reflectAnswer(input: {
    repository: string;
    issueNumber: number;
    body: string;
    idempotencyKey: string;
  }): Promise<{ externalCommentId: string }>;
};

export function reflectionNaturalKey(input: {
  tenantId: string;
  spaceKey: string;
  projectKey: string;
  issueKey: string;
  draftId: string;
}): string {
  return [
    input.tenantId,
    "backlog",
    input.spaceKey,
    input.projectKey,
    input.issueKey,
    "draft",
    input.draftId,
  ].join(":");
}

export function githubReflectionNaturalKey(input: {
  tenantId: string;
  repository: string;
  issueNumber: number;
  draftId: string;
}): string {
  return [
    input.tenantId,
    "github",
    input.repository,
    String(input.issueNumber),
    "draft",
    input.draftId,
  ].join(":");
}
