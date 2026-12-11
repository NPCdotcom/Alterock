import {
  GitHubConnectorError,
  type GitHubIssueRef,
  type GitHubIssueWriter,
} from "@alterock/domain";

export type LiveGitHubIssueWriterOptions = {
  token: string;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
};

type GhIssue = {
  number?: number;
  html_url?: string;
  body?: string | null;
};

/**
 * Live GitHub Issues writer (REST).
 * findByMarker uses search API; createIssue posts to /repos/{owner}/{repo}/issues.
 */
export class LiveGitHubIssueWriter implements GitHubIssueWriter {
  readonly mode = "live" as const;
  readonly #token: string;
  readonly #apiBase: string;
  readonly #fetch: typeof fetch;

  constructor(options: LiveGitHubIssueWriterOptions) {
    this.#token = options.token.trim();
    this.#apiBase =
      options.apiBaseUrl?.replace(/\/$/, "") ?? "https://api.github.com";
    this.#fetch = options.fetchImpl ?? fetch;
  }

  async findByMarker(input: {
    repository: string;
    marker: string;
  }): Promise<GitHubIssueRef | null> {
    const q = `repo:${input.repository} in:body "${input.marker}"`;
    const url = new URL(`${this.#apiBase}/search/issues`);
    url.searchParams.set("q", q);
    url.searchParams.set("per_page", "5");

    const response = await this.#request(url, { method: "GET" });
    if (response.status >= 500) {
      throw new GitHubConnectorError(
        "transient_dependency",
        `github search upstream ${response.status}`,
      );
    }
    if (!response.ok) {
      throw new GitHubConnectorError(
        "permanent_dependency",
        `github search failed (${response.status})`,
      );
    }
    const json = (await response.json()) as {
      items?: GhIssue[];
    };
    const hit = (json.items ?? []).find((item) =>
      (item.body ?? "").includes(input.marker),
    );
    if (!hit?.number || !hit.html_url) {
      return null;
    }
    return { number: hit.number, url: hit.html_url };
  }

  async createIssue(input: {
    repository: string;
    title: string;
    body: string;
    marker: string;
  }): Promise<GitHubIssueRef> {
    const body = input.body.includes(input.marker)
      ? input.body
      : `${input.marker}\n\n${input.body}`;
    const url = `${this.#apiBase}/repos/${input.repository}/issues`;
    const response = await this.#request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: input.title, body }),
    });
    if (response.status >= 500) {
      throw new GitHubConnectorError(
        "transient_dependency",
        `github create upstream ${response.status}`,
      );
    }
    if (!response.ok) {
      const text = await response.text();
      throw new GitHubConnectorError(
        response.status === 401 || response.status === 403
          ? "permanent_dependency"
          : "permanent_dependency",
        `github create failed (${response.status}): ${text.slice(0, 200)}`,
      );
    }
    const json = (await response.json()) as GhIssue;
    if (!json.number || !json.html_url) {
      throw new GitHubConnectorError(
        "permanent_dependency",
        "github create response missing number/url",
      );
    }
    return { number: json.number, url: json.html_url };
  }

  async #request(
    url: string | URL,
    init: RequestInit,
  ): Promise<Response> {
    try {
      return await this.#fetch(url, {
        ...init,
        headers: {
          accept: "application/vnd.github+json",
          authorization: `Bearer ${this.#token}`,
          "x-github-api-version": "2022-11-28",
          ...(init.headers ?? {}),
        },
      });
    } catch (error) {
      throw new GitHubConnectorError(
        "transient_dependency",
        `github network error: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
