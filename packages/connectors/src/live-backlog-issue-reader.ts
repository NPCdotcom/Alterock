import {
  FetchConnectorError,
  type BacklogIssueReader,
  type CanonicalIssue,
} from "@alterock/domain";

export type LiveBacklogIssueReaderOptions = {
  spaceKey: string;
  apiKey: string;
  /** Override for tests. Default: https://{space}.backlog.com */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
};

type BacklogIssueJson = {
  issueKey?: string;
  summary?: string;
  description?: string;
  created?: string;
  createdUser?: { name?: string; userId?: string };
};

/**
 * Live Backlog REST reader (api/v2/issues/{issueKey}).
 * @see https://developer.nulab.com/docs/backlog/api/2/get-issue/
 */
export class LiveBacklogIssueReader implements BacklogIssueReader {
  readonly mode = "live" as const;
  readonly #spaceKey: string;
  readonly #apiKey: string;
  readonly #baseUrl: string;
  readonly #fetch: typeof fetch;

  constructor(options: LiveBacklogIssueReaderOptions) {
    this.#spaceKey = options.spaceKey.trim();
    this.#apiKey = options.apiKey.trim();
    this.#baseUrl =
      options.baseUrl?.replace(/\/$/, "") ??
      `https://${this.#spaceKey.toLowerCase()}.backlog.com`;
    this.#fetch = options.fetchImpl ?? fetch;
  }

  async fetchCanonicalIssue(input: {
    tenantId: string;
    spaceKey: string;
    projectKey: string;
    issueKey: string;
  }): Promise<CanonicalIssue> {
    const url = new URL(
      `${this.#baseUrl}/api/v2/issues/${encodeURIComponent(input.issueKey)}`,
    );
    url.searchParams.set("apiKey", this.#apiKey);

    let response: Response;
    try {
      response = await this.#fetch(url, {
        method: "GET",
        headers: { accept: "application/json" },
      });
    } catch (error) {
      throw new FetchConnectorError(
        "transient_dependency",
        `backlog fetch network error: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    if (response.status === 404) {
      throw new FetchConnectorError(
        "source_not_found",
        `backlog issue not found: ${input.issueKey}`,
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new FetchConnectorError(
        "permanent_dependency",
        `backlog auth failed (${response.status})`,
      );
    }
    if (response.status >= 500) {
      throw new FetchConnectorError(
        "transient_dependency",
        `backlog upstream ${response.status}`,
      );
    }
    if (!response.ok) {
      throw new FetchConnectorError(
        "permanent_dependency",
        `backlog fetch failed (${response.status})`,
      );
    }

    const json = (await response.json()) as BacklogIssueJson;
    const title = typeof json.summary === "string" ? json.summary.trim() : "";
    if (!title) {
      throw new FetchConnectorError(
        "permanent_dependency",
        "backlog issue missing summary",
      );
    }

    const space = input.spaceKey || this.#spaceKey;
    return {
      tenantId: input.tenantId,
      spaceKey: space,
      projectKey: input.projectKey,
      issueKey: json.issueKey?.trim() || input.issueKey,
      title,
      body: typeof json.description === "string" ? json.description : "",
      createdAt: typeof json.created === "string" ? json.created : null,
      createdBy:
        json.createdUser?.name?.trim() ||
        json.createdUser?.userId?.trim() ||
        null,
      sourceUrl: `https://${space.toLowerCase()}.backlog.com/view/${input.issueKey}`,
    };
  }
}
