import {
  SetSourceAccessRequestSchema,
  SourceAccessResponseSchema,
  TaxonomyHomeQuerySchema,
  type SourceAccessResponse,
} from "@alterock/contracts";
import {
  setProductSourceAccess,
  type TenantProductCatalogRepository,
} from "@alterock/domain";

type Deps = {
  catalog: TenantProductCatalogRepository;
  defaultTenantId: string;
  now?: string;
};

const ERROR_NAME = { 400: "invalid_input", 404: "not_found" } as const;
type Result = Promise<
  | { status: 200; body: SourceAccessResponse }
  | {
      status: 400 | 404;
      body: { error: string; category: string; message: string };
    }
>;

function fail(status: 400 | 404, message: string) {
  const error = ERROR_NAME[status];
  return { status, body: { error, category: error, message } };
}

/** Whether files of the product may be read. "_company" is no product: 404. */
export async function handleGetSourceAccess(query: unknown, deps: Deps): Result {
  const parsed = TaxonomyHomeQuerySchema.safeParse(query);
  if (!parsed.success) return fail(400, "homeId is invalid");
  const { homeId, tenantId = deps.defaultTenantId } = parsed.data;
  const product = (await deps.catalog.getCatalog())?.products.find(
    (item) => item.tenantId === tenantId && item.productId === homeId,
  );
  if (!product) return fail(404, "product not found");
  return {
    status: 200,
    body: SourceAccessResponseSchema.parse({
      tenantId,
      homeId,
      issueRepository: product.githubRepository,
      access: product.sourceAccess ?? null,
    }),
  };
}

export async function handleSetSourceAccess(
  rawBody: unknown,
  actor: string,
  deps: Deps,
): Result {
  const parsed = SetSourceAccessRequestSchema.safeParse(rawBody);
  if (!parsed.success) return fail(400, "repository, paths or permission is invalid");
  const { homeId, tenantId = deps.defaultTenantId, ...access } = parsed.data;
  const home = { tenantId, homeId };
  const result = await setProductSourceAccess({
    ...access,
    catalog: deps.catalog,
    home,
    actor,
    now: deps.now,
  });
  switch (result.kind) {
    case "not_found":
      return fail(404, "product not found");
    case "rejected":
      return fail(400, result.reason);
    default:
      return handleGetSourceAccess(home, deps);
  }
}
