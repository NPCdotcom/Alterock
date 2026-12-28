import type { ProductSourceFile, ProductSourceReader } from "@alterock/domain";

/** Reads files at a fixed commit. Public repositories need no token. */
export class GitHubSourceReader implements ProductSourceReader {
  constructor(
    private readonly options: { token?: string; fetchImpl?: typeof fetch } = {},
  ) {}

  async #get(path: string, accept: string): Promise<Response> {
    const response = await (this.options.fetchImpl ?? fetch)(
      `https://api.github.com/repos/${path}`,
      {
        headers: {
          accept,
          "user-agent": "alterock",
          "x-github-api-version": "2022-11-28",
          ...(this.options.token && { authorization: `Bearer ${this.options.token}` }),
        },
        signal: AbortSignal.timeout(30_000),
      },
    );
    // GitHub answers 404, not 403, for a private repository it will not show.
    if ([401, 403, 404].includes(response.status)) {
      throw new Error(
        `github source http ${response.status}: not found, or GITHUB_READ_TOKEN may not read it`,
      );
    }
    if (!response.ok) {
      throw new Error(`github source http ${response.status}`);
    }
    return response;
  }

  /** The newest commit of the default branch. */
  async latestCommit(repository: string): Promise<string> {
    const response = await this.#get(
      `${repository}/commits/HEAD`,
      "application/vnd.github.sha",
    );
    return (await response.text()).trim();
  }

  async listFiles(input: {
    repository: string;
    commit: string;
  }): Promise<ProductSourceFile[]> {
    const response = await this.#get(
      `${input.repository}/git/trees/${encodeURIComponent(input.commit)}?recursive=1`,
      "application/vnd.github+json",
    );
    const body = (await response.json()) as {
      truncated?: boolean;
      tree?: Array<{ path: string; type: string; size?: number; sha?: string }>;
    };
    if (body.truncated) {
      throw new Error("github file list is incomplete; the repository is too large");
    }
    return (body.tree ?? [])
      .filter((entry) => entry.type === "blob")
      .map((entry) => ({ path: entry.path, size: entry.size ?? 0, sha: entry.sha }));
  }

  async readFile(input: { repository: string; commit: string; path: string }) {
    const path = input.path.split("/").map(encodeURIComponent).join("/");
    const response = await this.#get(
      `${input.repository}/contents/${path}?ref=${encodeURIComponent(input.commit)}`,
      "application/vnd.github.raw+json",
    );
    return {
      text: await response.text(),
      url: `https://github.com/${input.repository}/blob/${input.commit}/${path}`,
    };
  }
}
