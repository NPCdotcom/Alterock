import type {
  GitHubOrgRepository,
  GitHubOrgRepositoryLister,
} from "@alterock/domain";

export type LiveGitHubOrgListerOptions = {
  token: string;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
};

/**
 * B-C: list repositories under a GitHub org/user (REST).
 */
export class LiveGitHubOrgLister implements GitHubOrgRepositoryLister {
  readonly #token: string;
  readonly #apiBase: string;
  readonly #fetch: typeof fetch;

  constructor(options: LiveGitHubOrgListerOptions) {
    this.#token = options.token.trim();
    this.#apiBase =
      options.apiBaseUrl?.replace(/\/$/, "") ?? "https://api.github.com";
    this.#fetch = options.fetchImpl ?? fetch;
  }

  async listOrgRepositories(input: {
    org: string;
    query?: string;
    limit?: number;
  }): Promise<GitHubOrgRepository[]> {
    const limit = Math.min(Math.max(input.limit ?? 30, 1), 100);
    const url = new URL(`${this.#apiBase}/orgs/${encodeURIComponent(input.org)}/repos`);
    url.searchParams.set("per_page", String(Math.min(limit, 100)));
    url.searchParams.set("sort", "updated");
    url.searchParams.set("type", "all");

    let response = await this.#request(url);
    if (response.status === 404) {
      // Fall back to user repos when org endpoint misses.
      const userUrl = new URL(
        `${this.#apiBase}/users/${encodeURIComponent(input.org)}/repos`,
      );
      userUrl.searchParams.set("per_page", String(Math.min(limit, 100)));
      userUrl.searchParams.set("sort", "updated");
      userUrl.searchParams.set("type", "all");
      response = await this.#request(userUrl);
    }
    if (!response.ok) {
      throw new Error(`github list repos failed (${response.status})`);
    }
    const rows = (await response.json()) as Array<{
      full_name?: string;
      name?: string;
      private?: boolean;
      description?: string | null;
      html_url?: string;
    }>;
    const query = input.query?.trim().toLowerCase();
    const mapped = rows
      .map((row) => ({
        fullName: row.full_name ?? "",
        name: row.name ?? "",
        private: Boolean(row.private),
        description: row.description ?? null,
        htmlUrl: row.html_url ?? "",
      }))
      .filter((row) => row.fullName && row.name);
    if (!query) {
      return mapped.slice(0, limit);
    }
    return mapped
      .filter(
        (row) =>
          row.name.toLowerCase().includes(query) ||
          row.fullName.toLowerCase().includes(query) ||
          (row.description ?? "").toLowerCase().includes(query),
      )
      .slice(0, limit);
  }

  async #request(url: URL): Promise<Response> {
    return this.#fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${this.#token}`,
        "User-Agent": "alterock-connectors",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
  }
}
