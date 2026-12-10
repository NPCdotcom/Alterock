import {
  FetchConnectorError,
  type BacklogIssueReader,
  type CanonicalIssue,
} from "@alterock/domain";

export type MockBacklogIssueSeed = CanonicalIssue;

export class MockBacklogIssueReader implements BacklogIssueReader {
  readonly mode = "mock" as const;
  private readonly issues = new Map<string, CanonicalIssue>();
  nextError: FetchConnectorError | null = null;

  seed(issue: MockBacklogIssueSeed): void {
    this.issues.set(this.#key(issue), issue);
  }

  async fetchCanonicalIssue(input: {
    tenantId: string;
    spaceKey: string;
    projectKey: string;
    issueKey: string;
  }): Promise<CanonicalIssue> {
    if (this.nextError) {
      const error = this.nextError;
      this.nextError = null;
      throw error;
    }

    const existing = this.issues.get(this.#key(input));
    if (existing) {
      return { ...existing };
    }

    return {
      tenantId: input.tenantId,
      spaceKey: input.spaceKey,
      projectKey: input.projectKey,
      issueKey: input.issueKey,
      title: `[mock] ${input.issueKey}`,
      body: "Synthetic backlog issue for local development.",
      createdAt: null,
      createdBy: null,
      sourceUrl: `https://${input.spaceKey.toLowerCase()}.backlog.com/view/${input.issueKey}`,
    };
  }

  #key(input: {
    tenantId: string;
    spaceKey: string;
    projectKey: string;
    issueKey: string;
  }): string {
    return `${input.tenantId}:${input.spaceKey}:${input.projectKey}:${input.issueKey}`;
  }
}
