import type {
  ProductSourceAccess,
  TenantProductCatalogRepository,
} from "./types.js";

const GITHUB_REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** What may be read of one product. */
export type ProductSource = { repository: string; paths: string[] };

type ProductKey = { tenantId: string; homeId: string };

/** Folders end with "/" and cover everything below them. */
export function isPathCovered(path: string, paths: readonly string[]): boolean {
  return paths.some((entry) =>
    entry.endsWith("/") ? path.startsWith(entry) : path === entry,
  );
}

/** Repository, version and path of a file address on GitHub, or null. */
export function productFileOf(
  address: string,
): { repository: string; ref: string; path: string } | null {
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  const file = url.pathname.match(/^\/([^/]+\/[^/]+)\/blob\/([^/]+)\/(.+)$/);
  if (url.protocol !== "https:" || url.hostname !== "github.com" || !file) return null;
  try {
    const path = decodeURIComponent(file[3]!);
    // Would leave the repository, and requests carry our token.
    return path.split("/").some((part) => part === "." || part === "..")
      ? null
      : { repository: file[1]!, ref: decodeURIComponent(file[2]!), path };
  } catch {
    return null;
  }
}

/** Whether text taken from this file may be used now. Unknown addresses may not. */
export function mayUseProductFile(
  address: string | undefined,
  source: ProductSource | null,
): boolean {
  const file = address ? productFileOf(address) : null;
  return (
    file !== null &&
    source !== null &&
    file.repository.toLowerCase() === source.repository.toLowerCase() &&
    isPathCovered(file.path, source.paths)
  );
}

/**
 * The only way to learn what may be read. The repository issues are sent to is
 * never used: sending issues there is no permission to read it.
 */
export async function productSourceOf(
  catalog: Pick<TenantProductCatalogRepository, "getCatalog">,
  { tenantId, homeId }: ProductKey,
): Promise<ProductSource | null> {
  const product = (await catalog.getCatalog())?.products.find(
    (item) => item.tenantId === tenantId && item.productId === homeId,
  );
  const access = product?.sourceAccess;
  return product?.status === "active" && access?.allowed && access.paths.length > 0
    ? { repository: access.repository, paths: access.paths }
    : null;
}

export type SetProductSourceAccessResult =
  | { kind: "saved"; access: ProductSourceAccess }
  | { kind: "not_found" }
  | { kind: "rejected"; reason: string };

export async function setProductSourceAccess(input: {
  catalog: TenantProductCatalogRepository;
  home: ProductKey;
  allowed: boolean;
  repository: string;
  paths: string[];
  permission: string;
  actor: string;
  now?: string;
}): Promise<SetProductSourceAccessResult> {
  const repository = input.repository.trim();
  const paths = [...new Set(input.paths.map((path) => path.trim()).filter(Boolean))];
  const permission = input.permission.trim();
  if (input.allowed) {
    if (!GITHUB_REPO_PATTERN.test(repository)) {
      return { kind: "rejected", reason: "repository must look like owner/repo" };
    }
    if (paths.length === 0) {
      return { kind: "rejected", reason: "list at least one folder or file" };
    }
    if (!permission) {
      return { kind: "rejected", reason: "write who gave the permission" };
    }
  }
  const access: ProductSourceAccess = {
    allowed: input.allowed,
    repository,
    paths,
    permission,
    setBy: input.actor,
    setAt: input.now ?? new Date().toISOString(),
  };
  const saved = await input.catalog.setProductSourceAccess({
    tenantId: input.home.tenantId,
    productId: input.home.homeId,
    access,
  });
  return saved ? { kind: "saved", access } : { kind: "not_found" };
}
