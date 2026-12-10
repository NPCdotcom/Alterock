import {
  BacklogReflectionError,
  type BacklogAnswerReflector,
} from "@alterock/domain";

export type MockBacklogAnswerReflection = {
  tenantId: string;
  spaceKey: string;
  projectKey: string;
  issueKey: string;
  body: string;
  idempotencyKey: string;
  externalCommentId: string;
};

export class MockBacklogAnswerReflector implements BacklogAnswerReflector {
  readonly mode = "mock" as const;
  readonly reflections: MockBacklogAnswerReflection[] = [];
  nextError: Error | null = null;
  private nextComment = 1;

  async reflectAnswer(input: {
    tenantId: string;
    spaceKey: string;
    projectKey: string;
    issueKey: string;
    body: string;
    idempotencyKey: string;
  }): Promise<{ externalCommentId: string }> {
    if (this.nextError) {
      const error = this.nextError;
      this.nextError = null;
      throw error instanceof BacklogReflectionError
        ? error
        : new BacklogReflectionError(error.message);
    }
    const externalCommentId = `mock-comment-${this.nextComment++}`;
    this.reflections.push({
      ...input,
      externalCommentId,
    });
    return { externalCommentId };
  }
}
