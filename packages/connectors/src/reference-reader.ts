import {
  filterSourcePaths,
  OFFICIAL_TOOLS,
  productFileOf,
  type ProductSourceReader,
  type ReadReference,
} from "@alterock/domain";

/** Official sites pages may be read from, unless REFERENCE_HOSTS says otherwise. */
export const DEFAULT_REFERENCE_HOSTS = [
  ...new Set(
    OFFICIAL_TOOLS.flatMap((tool) =>
      tool.pages.map((page) => new URL(page.url).hostname),
    ),
  ),
];

const MAX_BYTES = 3_000_000;
const MAX_REDIRECTS = 3;

export function referenceHostsFromEnv(env: { REFERENCE_HOSTS?: string }): string[] {
  const hosts = (env.REFERENCE_HOSTS ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  return hosts.length > 0 ? hosts : DEFAULT_REFERENCE_HOSTS;
}

/**
 * Reads one page a person registered: a page of a listed official site, or a
 * file the product allows us to read. Nothing else can be reached.
 */
export function createReferenceReader(options: {
  hosts: readonly string[];
  files: Pick<ProductSourceReader, "readFile">;
  fetchImpl?: typeof fetch;
}): ReadReference {
  const allowed = (url: URL) =>
    url.protocol === "https:" &&
    !url.port &&
    !url.username &&
    !url.password &&
    options.hosts.includes(url.hostname);

  return async ({ url: address, source }) => {
    if (!URL.canParse(address)) return { kind: "rejected", reason: "invalid_url" };
    let url = new URL(address);
    url.hash = "";

    if (url.protocol === "https:" && url.hostname === "github.com") {
      const file = productFileOf(url.href);
      if (!source) return { kind: "rejected", reason: "not_allowed" };
      if (!file || file.repository.toLowerCase() !== source.repository.toLowerCase()) {
        return { kind: "rejected", reason: "not_product_file" };
      }
      url.search = "";
      try {
        const { ref: commit, path } = file;
        if (filterSourcePaths([path], source.paths).length === 0) {
          return { kind: "rejected", reason: "not_allowed" };
        }
        const { text } = await options.files.readFile({
          repository: source.repository,
          commit,
          path,
        });
        return page("github", url.href, path, text);
      } catch {
        return { kind: "rejected", reason: "unreadable" };
      }
    }

    try {
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        if (!allowed(url)) return { kind: "rejected", reason: "host_not_listed" };
        const response = await (options.fetchImpl ?? fetch)(url, {
          redirect: "manual",
          headers: { accept: "text/html", "user-agent": "alterock" },
          signal: AbortSignal.timeout(15_000),
        });
        const next = response.headers.get("location");
        if (response.status >= 300 && response.status < 400 && next) {
          url = new URL(next, url);
          url.hash = "";
          continue;
        }
        const type = response.headers.get("content-type") ?? "";
        if (
          !response.ok ||
          !type.includes("text/html") ||
          Number(response.headers.get("content-length") ?? 0) > MAX_BYTES
        ) {
          return { kind: "rejected", reason: "unreadable" };
        }
        const html = (await response.text()).slice(0, MAX_BYTES);
        const { title, text } = pageText(html);
        return page("web", url.href, title || url.href, text);
      }
    } catch {
      // Falls through: the page could not be read.
    }
    return { kind: "rejected", reason: "unreadable" };
  };
}

function page(type: "web" | "github", url: string, title: string, text: string) {
  return text.trim()
    ? ({ kind: "read", type, url, title, text: text.trim() } as const)
    : ({ kind: "rejected", reason: "unreadable" } as const);
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
};

const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, name: string) => {
      if (!name.startsWith("#")) return ENTITIES[name.toLowerCase()] ?? all;
      const code = /^#x/i.test(name)
        ? parseInt(name.slice(2), 16)
        : Number(name.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    });

/** The main text of a page, one block a line. */
export function pageText(html: string): { title: string; text: string } {
  const main =
    html.match(/<main\b[\s\S]*<\/main>/i)?.[0] ??
    html.match(/<article\b[\s\S]*<\/article>/i)?.[0] ??
    html.match(/<body\b[\s\S]*<\/body>/i)?.[0] ??
    "";
  // Some sites put buttons and notices above the heading. Which page helps is
  // judged by its first lines, so the text starts at the heading.
  const heading = Math.max(0, main.search(/<h1\b/i));
  const text = plain(
    main
      .slice(heading)
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<(script|style|nav|svg|footer|noscript|template)\b[\s\S]*?<\/\1>/gi, "")
      .replace(/<(br|\/p|\/li|\/h[1-6]|\/div|\/pre|\/tr|\/section)\b[^>]*>/gi, "\n"),
  )
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  const title =
    html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ??
    html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ??
    "";
  return { title: plain(title).replace(/\s+/g, " ").trim(), text };
}
