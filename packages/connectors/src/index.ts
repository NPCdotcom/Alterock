import type { IngestWebhookInput } from "@alterock/contracts";

export {
  MockBacklogIssueReader,
  type MockBacklogIssueSeed,
} from "./backlog-issue-reader.js";
export {
  MockBacklogAnswerReflector,
  type MockBacklogAnswerReflection,
} from "./backlog-answer-reflector.js";
export {
  MockGitHubAnswerReflector,
  type MockGitHubAnswerReflection,
} from "./github-answer-reflector.js";
export { MockGitHubIssueWriter } from "./github-issue-writer.js";
export {
  LiveBacklogIssueReader,
  type LiveBacklogIssueReaderOptions,
} from "./live-backlog-issue-reader.js";
export {
  LiveGitHubIssueWriter,
  type LiveGitHubIssueWriterOptions,
} from "./live-github-issue-writer.js";
export {
  LiveGitHubOrgLister,
  type LiveGitHubOrgListerOptions,
} from "./live-github-org-lister.js";
export { createReferenceReader, referenceHostsFromEnv } from "./reference-reader.js";
export { GitHubSourceReader } from "./github-source-reader.js";
export {
  createBacklogIssueReaderFromEnv,
  createGitHubIssueWriterFromEnv,
  createGitHubOrgListerFromEnv,
  resolveConnectorMode,
  createProductSourceReaderFromEnv,
  resolveGitHubTokenFromEnv,
  type ConnectorMode,
} from "./create-connectors-from-env.js";
export {
  AzureJobQueueTransport,
  createAzureJobQueueTransport,
  createAzureJobQueueTransportFromEnv,
  type AzureJobQueueTransportOptions,
  type AzureQueueEnv,
  type AzureQueueSender,
  type AzureQueueSenderResolver,
  type CreateAzureJobQueueTransportInput,
} from "./azure-job-queue-transport.js";
export {
  AZURITE_CONNECTION_STRING,
  AZURITE_QUEUE_HOST,
  AZURITE_QUEUE_PORT,
} from "./azurite-connection.js";

export interface BacklogConnector {
  readonly mode: "mock" | "live";
  fetchIssue(project: string, issueKey: string): Promise<IngestWebhookInput>;
  reflectAnswer(project: string, issueKey: string, body: string): Promise<void>;
}

export interface GitHubConnector {
  ensureIssue(input: {
    title: string;
    body: string;
    labels: string[];
  }): Promise<{ number: number; url: string }>;
}

export class MockBacklogConnector implements BacklogConnector {
  readonly mode = "mock" as const;

  async fetchIssue(project: string, issueKey: string): Promise<IngestWebhookInput> {
    return {
      tenantId: "alterbooth",
      backlogProject: project,
      backlogIssueKey: issueKey,
      title: `[mock] ${issueKey}`,
      body: "Synthetic backlog issue for local development.",
      sourceEventId: `mock-${issueKey}`,
    };
  }

  async reflectAnswer(project: string, issueKey: string, body: string): Promise<void> {
    // Prefer MockBacklogAnswerReflector for domain reflection S1+.
    void project;
    void issueKey;
    void body;
  }
}

export class MockGitHubConnector implements GitHubConnector {
  private next = 1;

  async ensureIssue(input: {
    title: string;
    body: string;
    labels: string[];
  }): Promise<{ number: number; url: string }> {
    const number = this.next++;
    return {
      number,
      url: `https://github.com/NPCdotcom/Alterock/issues/${number}?title=${encodeURIComponent(input.title)}`,
    };
  }
}
