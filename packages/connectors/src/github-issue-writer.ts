import {
  GitHubConnectorError,
  type GitHubIssueRef,
  type GitHubIssueWriter,
} from "@alterock/domain";

type StoredIssue = GitHubIssueRef & {
  repository: string;
  title: string;
  body: string;
};

export class MockGitHubIssueWriter implements GitHubIssueWriter {
  readonly mode = "mock" as const;
  private readonly issues = new Map<string, StoredIssue>();
  private next = 1;
  nextError: GitHubConnectorError | null = null;

  seed(issue: StoredIssue): void {
    this.issues.set(`${issue.repository}#${issue.number}`, issue);
  }

  async findByMarker(input: {
    repository: string;
    marker: string;
  }): Promise<GitHubIssueRef | null> {
    for (const issue of this.issues.values()) {
      if (issue.repository === input.repository && issue.body.includes(input.marker)) {
        return { number: issue.number, url: issue.url };
      }
    }
    return null;
  }

  async createIssue(input: {
    repository: string;
    title: string;
    body: string;
    marker: string;
  }): Promise<GitHubIssueRef> {
    if (this.nextError) {
      const error = this.nextError;
      this.nextError = null;
      throw error;
    }
    const number = this.next++;
    const stored: StoredIssue = {
      repository: input.repository,
      number,
      url: `https://github.com/${input.repository}/issues/${number}`,
      title: input.title,
      body: input.body.includes(input.marker)
        ? input.body
        : `${input.marker}\n\n${input.body}`,
    };
    this.issues.set(`${input.repository}#${number}`, stored);
    return { number: stored.number, url: stored.url };
  }
}
