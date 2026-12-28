import {
  DeleteWithdrawnTextRequestSchema,
  SetSourceAccessRequestSchema,
  SourceAccessResponseSchema,
  TaxonomyHomeQuerySchema,
  type SourceAccessResponse,
} from "@alterock/contracts";
import {
  deleteWithdrawnProductText,
  listWithdrawnProductText,
  productSourceOf,
  setProductSourceAccess,
  type AuditRepository,
  type KnowledgeDocumentRepository,
  type KnowledgeGenerationRepository,
  type LabelDocumentRepository,
  type TaxonomyRepository,
  type TenantProductCatalogRepository,
} from "@alterock/domain";

type Deps = {
  catalog: TenantProductCatalogRepository;
  documents: KnowledgeDocumentRepository;
  generations: KnowledgeGenerationRepository;
  labelDocuments: LabelDocumentRepository;
  taxonomy: TaxonomyRepository;
  defaultTenantId: string;
  now?: string;
};

const ERROR_NAME = { 400: "invalid_input", 404: "not_found", 409: "conflict" } as const;
type Result = Promise<
  | { status: 200; body: SourceAccessResponse }
  | {
      status: 400 | 404 | 409;
      body: { error: string; category: string; message: string };
    }
>;

function fail(status: 400 | 404 | 409, message: string) {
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
  const home = { tenantId, homeId };
  const [withdrawn, taxonomy] = await Promise.all([
    productSourceOf(deps.catalog, home).then((source) =>
      listWithdrawnProductText({ ...deps, home, source }),
    ),
    deps.taxonomy.getActiveCatalog(home),
  ]);
  const names = new Map(taxonomy?.labels.map((label) => [label.key, label.displayName]));
  return {
    status: 200,
    body: SourceAccessResponseSchema.parse({
      tenantId,
      homeId,
      issueRepository: product.githubRepository,
      access: product.sourceAccess ?? null,
      withdrawn: withdrawn.map((item) => ({
        ...item,
        title:
          item.kind === "label_document"
            ? (names.get(item.title) ?? item.title)
            : item.title,
      })),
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

/** Deletes chosen entries of the list for good. */
export async function handleDeleteWithdrawnText(
  rawBody: unknown,
  actor: string,
  deps: Deps & { audits: AuditRepository },
): Result {
  const parsed = DeleteWithdrawnTextRequestSchema.safeParse(rawBody);
  if (!parsed.success) return fail(400, "select at least one entry");
  const { homeId, tenantId = deps.defaultTenantId, items } = parsed.data;
  const home = { tenantId, homeId };
  const result = await deleteWithdrawnProductText({
    ...deps,
    home,
    source: await productSourceOf(deps.catalog, home),
    items,
    actor,
  });
  return result.kind === "deleted"
    ? handleGetSourceAccess(home, deps)
    : fail(result.kind === "conflict" ? 409 : 400, result.reason);
}
