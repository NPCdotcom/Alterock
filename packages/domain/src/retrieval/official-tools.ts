import {
  isPathCovered,
  type ProductSource,
} from "../catalog/product-source-access.js";
import type { ProductSourceReader } from "../documents/types.js";

/** A product asks about its tools too, so their official pages are evidence. */
export type OfficialTool = {
  toolId: string;
  name: string;
  /** Pages to register first. Read by a person's request, never by itself. */
  pages: ReadonlyArray<{ title: string; url: string }>;
  /** Package names in a package.json. */
  packages?: readonly string[];
  /** Files that only a user of the tool has. */
  files?: RegExp;
};

export const OFFICIAL_TOOLS: readonly OfficialTool[] = [
  {
    toolId: "github",
    name: "GitHub",
    pages: [
      { title: "GitHub とは", url: "https://docs.github.com/ja/get-started/start-your-journey/what-is-github" },
      { title: "最初のリポジトリとプルリクエスト", url: "https://docs.github.com/ja/get-started/using-github/hello-world" },
    ],
  },
  {
    toolId: "github-actions",
    name: "GitHub Actions",
    pages: [
      { title: "GitHub Actions の基本", url: "https://docs.github.com/ja/actions/get-started/understand-github-actions" },
      { title: "クイックスタート", url: "https://docs.github.com/ja/actions/get-started/quickstart" },
    ],
    files: /^\.github\/workflows\/[^/]+\.ya?ml$/,
  },
  {
    toolId: "git",
    name: "Git",
    pages: [
      { title: "リポジトリの取得", url: "https://git-scm.com/book/ja/v2/Git-%E3%81%AE%E5%9F%BA%E6%9C%AC-Git-%E3%83%AA%E3%83%9D%E3%82%B8%E3%83%88%E3%83%AA%E3%81%AE%E5%8F%96%E5%BE%97" },
    ],
  },
  {
    toolId: "azure-functions",
    name: "Azure Functions",
    pages: [{ title: "概要", url: "https://learn.microsoft.com/ja-jp/azure/azure-functions/functions-overview" }],
    packages: ["@azure/functions"],
    files: /(^|\/)host\.json$/,
  },
  {
    toolId: "azure-static-web-apps",
    name: "Azure Static Web Apps",
    pages: [{ title: "概要", url: "https://learn.microsoft.com/ja-jp/azure/static-web-apps/overview" }],
    files: /(^|\/)staticwebapp\.config\.json$/,
  },
  {
    toolId: "azure-queue-storage",
    name: "Azure Queue Storage",
    pages: [{ title: "概要", url: "https://learn.microsoft.com/ja-jp/azure/storage/queues/storage-queues-introduction" }],
    packages: ["@azure/storage-queue"],
  },
  {
    toolId: "bicep",
    name: "Bicep",
    pages: [{ title: "概要", url: "https://learn.microsoft.com/ja-jp/azure/azure-resource-manager/bicep/overview" }],
    files: /\.bicep$/,
  },
  {
    toolId: "aspnet-core",
    name: "ASP.NET Core",
    pages: [{ title: "概要", url: "https://learn.microsoft.com/ja-jp/aspnet/core/overview" }],
    files: /(^|\/)appsettings\.json$/,
  },
  {
    toolId: "cloudflare-workers",
    name: "Cloudflare Workers",
    pages: [
      { title: "概要", url: "https://developers.cloudflare.com/workers/" },
      { title: "はじめ方", url: "https://developers.cloudflare.com/workers/get-started/guide/" },
    ],
    packages: ["wrangler"],
    files: /(^|\/)wrangler\.(toml|jsonc?)$/,
  },
  {
    toolId: "react",
    name: "React",
    pages: [{ title: "クイックスタート", url: "https://ja.react.dev/learn" }],
    packages: ["react"],
  },
  {
    toolId: "vite",
    name: "Vite",
    pages: [{ title: "はじめに", url: "https://ja.vite.dev/guide/" }],
    packages: ["vite"],
  },
  {
    toolId: "nextjs",
    name: "Next.js",
    pages: [{ title: "ドキュメント", url: "https://nextjs.org/docs" }],
    packages: ["next"],
  },
  {
    toolId: "hono",
    name: "Hono",
    pages: [{ title: "ドキュメント", url: "https://hono.dev/docs" }],
    packages: ["hono"],
  },
  {
    toolId: "typescript",
    name: "TypeScript",
    pages: [{ title: "はじめに", url: "https://www.typescriptlang.org/docs/handbook/typescript-from-scratch.html" }],
    packages: ["typescript"],
    files: /(^|\/)tsconfig\.json$/,
  },
  {
    toolId: "playwright",
    name: "Playwright",
    pages: [{ title: "導入", url: "https://playwright.dev/docs/intro" }],
    packages: ["@playwright/test", "playwright"],
  },
  {
    toolId: "drizzle",
    name: "Drizzle ORM",
    pages: [{ title: "概要", url: "https://orm.drizzle.team/docs/overview" }],
    packages: ["drizzle-orm"],
  },
  {
    toolId: "zod",
    name: "Zod",
    pages: [{ title: "はじめに", url: "https://zod.dev/" }],
    packages: ["zod"],
  },
  {
    toolId: "postgresql",
    name: "PostgreSQL",
    pages: [{ title: "PostgreSQL とは", url: "https://www.postgresql.org/docs/current/intro-whatis.html" }],
    packages: ["pg", "postgres"],
  },
  {
    toolId: "docker",
    name: "Docker",
    pages: [{ title: "コンテナーとは", url: "https://docs.docker.com/learn/content/what-is-a-container/" }],
    files: /(^|\/)(Dockerfile|(docker-)?compose\.ya?ml)$/,
  },
  {
    toolId: "python",
    name: "Python",
    pages: [{ title: "チュートリアル", url: "https://docs.python.org/ja/3/tutorial/index.html" }],
    files: /(^|\/)(requirements\.txt|pyproject\.toml)$/,
  },
];

export type ProductTools =
  /** foundIn: the file that shows the product uses the tool. */
  | { kind: "read"; foundIn: Map<string, string> }
  /** The product's files may not be read. */
  | { kind: "not_allowed" }
  | { kind: "unreadable" };

const MAX_MANIFESTS = 20;

/**
 * Finds the tools a product uses from the files we may read. The result belongs
 * to the product and is only shown to the person looking at that product.
 */
export async function findProductTools(
  source: ProductSource | null,
  files: ProductSourceReader,
): Promise<ProductTools> {
  if (!source) return { kind: "not_allowed" };
  const { repository } = source;
  try {
    const commit = await files.latestCommit(repository);
    const paths = (await files.listFiles({ repository, commit }))
      .map((file) => file.path)
      .filter(
        (path) =>
          isPathCovered(path, source.paths) && !path.includes("node_modules/"),
      );
    const packages = new Map<string, string>();
    const manifests = paths
      .filter((path) => /(^|\/)package\.json$/.test(path))
      .slice(0, MAX_MANIFESTS);
    for (const [index, names] of (
      await Promise.all(
        manifests.map(async (path) =>
          packageNames((await files.readFile({ repository, commit, path })).text),
        ),
      )
    ).entries()) {
      for (const name of names) {
        if (!packages.has(name)) packages.set(name, manifests[index]!);
      }
    }
    const foundIn = new Map<string, string>();
    for (const tool of OFFICIAL_TOOLS) {
      const found =
        tool.packages?.map((name) => packages.get(name)).find(Boolean) ??
        paths.find((path) => tool.files?.test(path));
      if (found) foundIn.set(tool.toolId, found);
    }
    return { kind: "read", foundIn };
  } catch {
    return { kind: "unreadable" };
  }
}

function packageNames(text: string): string[] {
  try {
    const manifest = JSON.parse(text) as Record<string, unknown> | null;
    return ["dependencies", "devDependencies"].flatMap((key) =>
      Object.keys((manifest?.[key] as object | undefined) ?? {}),
    );
  } catch {
    return [];
  }
}
