import {
  GitHubReflectionError,
  type GitHubAnswerReflector,
} from "@alterock/domain";

export type MockGitHubAnswerReflection = {
  repository: string;
  issueNumber: number;
  body: string;
  idempotencyKey: string;
  externalCommentId: string;
};

export class MockGitHubAnswerReflector implements GitHubAnswerReflector {
  readonly mode = "mock" as const;
  readonly reflections: MockGitHubAnswerReflection[] = [];
  nextError: Error | null = null;
  private nextComment = 1;

  async reflectAnswer(input: {
    repository: string;
    issueNumber: number;
    body: string;
    idempotencyKey: string;
  }): Promise<{ externalCommentId: string }> {
    if (this.nextError) {
      const error = this.nextError;
      this.nextError = null;
      throw error instanceof GitHubReflectionError
        ? error
        : new GitHubReflectionError(error.message);
    }
    const externalCommentId = `mock-gh-comment-${this.nextComment++}`;
    this.reflections.push({
      ...input,
      externalCommentId,
    });
    return { externalCommentId };
  }
}
