import {
  ConfirmLabelDocumentRequestSchema,
  LabelDocumentsResponseSchema,
  PublishLabelDocumentRequestSchema,
  RequestLabelDocumentRequestSchema,
  SaveReceivedMaterialRequestSchema,
  TaxonomyHomeQuerySchema,
  type LabelDocumentsResponse,
} from "@alterock/contracts";
import {
  canHaveLabelDocument,
  confirmLabelDocument,
  deleteReceivedMaterial,
  dismissLabelDocument,
  ensureTaxonomyCatalog,
  isLabelDocumentOutdated,
  isPathCovered,
  listConfirmedAnswers,
  listHomeInquiries,
  productSourceOf,
  publishLabelDocument,
  questionsOfLabel,
  requestLabelDocument,
  saveReceivedMaterial,
  sectionBody,
  undoLabelDocument,
  withdrawnSourcesOf,
  type AuditRepository,
  type ChangeLabelDocumentResult,
  type LabelDocumentDeps,
  type LabelDocumentEvent,
  type LabelDocumentRecord,
  type TaxonomyHomeKey,
  type TenantProductCatalogRepository,
} from "@alterock/domain";

export type LabelDocumentHandlerDeps = LabelDocumentDeps & {
  catalog: TenantProductCatalogRepository;
  defaultTenantId: string;
  now?: string;
};

const ERROR_NAME = { 400: "invalid_input", 404: "not_found", 409: "conflict" } as const;
type ErrorStatus = keyof typeof ERROR_NAME;
type Result = Promise<
  | { status: 200 | 202; body: LabelDocumentsResponse }
  | {
      status: ErrorStatus;
      body: { error: string; category: string; message: string };
    }
>;

function fail(status: ErrorStatus, message: string) {
  const error = ERROR_NAME[status];
  return { status, body: { error, category: error, message } };
}

function draftView(document: LabelDocumentRecord) {
  const material = new Map(document.materials.map((item) => [item.ref, item]));
  const question = new Map(document.questions.map((item) => [item.ref, item.title]));
  return {
    documentId: document.documentId,
    state: document.state,
    error: document.error,
    commit: document.commit,
    createdAt: document.createdAt,
    notes: document.notes,
    sections: (document.draft?.sections ?? []).map((section, index) => ({
      sectionId: `s${index + 1}`,
      heading: section.heading,
      body: sectionBody(section),
      conflicts: section.conflicts,
      problems: section.problems,
      questions: section.questionRefs.map((ref) => question.get(ref) ?? ref),
      citations: section.statements.flatMap((statement) =>
        statement.citations.map(({ ref, quote }) => ({
          title: material.get(ref)?.title ?? ref,
          kind: material.get(ref)?.kind ?? "unknown",
          url: material.get(ref)?.url,
          quote,
        })),
      ),
    })),
    unanswered: (document.draft?.unanswered ?? []).map((item) => ({
      title: question.get(item.questionRef) ?? item.questionRef,
      missing: item.missing,
    })),
  };
}

async function toView(
  home: TaxonomyHomeKey,
  deps: LabelDocumentHandlerDeps,
): Promise<LabelDocumentsResponse> {
  const [{ catalog }, inquiries, answers, documents, source, received] = await Promise.all([
    ensureTaxonomyCatalog({ home, repository: deps.taxonomy }),
    listHomeInquiries(home, deps.inquiries),
    listConfirmedAnswers(home, deps),
    deps.labelDocuments.listDocuments(home),
    productSourceOf(deps.catalog, home),
    deps.labelDocuments.listReceivedMaterials(home),
  ]);
  const last = (documents[0]?.include ?? []).filter((path) =>
    isPathCovered(path, source?.paths ?? []),
  );
  return LabelDocumentsResponseSchema.parse({
    ...home,
    repository: source?.repository,
    // People rarely change these, so the last choice is offered again.
    include: last.length > 0 ? last : (source?.paths ?? []),
    received: received.map(({ home: _home, ...material }) => material),
    labels: catalog.labels
      .filter((label) => label.status === "active" && canHaveLabelDocument(label.key))
      .map((label) => {
        const own = documents.filter((item) => item.labelKey === label.key);
        const published = own.find((item) => item.state === "published");
        const latest = own[0];
        const lastOf = (...actions: LabelDocumentEvent["action"][]) =>
          published?.events.filter(({ action }) => actions.includes(action)).at(-1);
        const shown = lastOf("published", "restored");
        return {
          labelKey: label.key,
          displayName: label.displayName,
          questions: questionsOfLabel(label.key, inquiries).map(
            ({ inquiryId, title }) => ({
              inquiryId,
              title,
              answered: answers.has(inquiryId),
            }),
          ),
          excludedInquiryIds: latest?.excludedInquiryIds ?? [],
          draft:
            latest && ["queued", "running", "ready", "failed"].includes(latest.state)
              ? draftView(latest)
              : null,
          published: published
            ? {
                documentId: published.documentId,
                sections: published.published,
                publishedAt: shown?.at,
                publishedBy: shown?.actor,
                outdated: isLabelDocumentOutdated(published, inquiries, answers),
                hasPrevious: own.some((item) => item.state === "superseded"),
                version: published.version,
                confirmedAt: lastOf("published", "confirmed")?.at,
                sourceCheck: published.sourceCheck
                  ? {
                      at: published.sourceCheck.at,
                      changed: published.sourceCheck.changed,
                      unavailable: published.sourceCheck.unavailable === true,
                      failed: published.sourceCheck.error !== undefined,
                    }
                  : null,
              }
            : null,
        };
      }),
  });
}

export async function handleGetLabelDocuments(
  query: unknown,
  deps: LabelDocumentHandlerDeps,
): Result {
  const parsed = TaxonomyHomeQuerySchema.safeParse(query);
  if (!parsed.success) return fail(400, "homeId is invalid");
  const home = {
    tenantId: parsed.data.tenantId ?? deps.defaultTenantId,
    homeId: parsed.data.homeId,
  };
  return { status: 200, body: await toView(home, deps) };
}

async function changed(
  result: ChangeLabelDocumentResult,
  deps: LabelDocumentHandlerDeps,
  status: 200 | 202 = 200,
): Result {
  switch (result.kind) {
    case "not_found":
      return fail(404, "document not found");
    case "conflict":
      return fail(409, result.reason);
    case "rejected":
      return fail(400, result.reason);
    default:
      return { status, body: await toView(result.document.home, deps) };
  }
}

/** Only queues the work; the worker reads the files and calls the AI. */
export async function handleRequestLabelDocument(
  rawBody: unknown,
  actor: string,
  deps: LabelDocumentHandlerDeps,
): Result {
  const parsed = RequestLabelDocumentRequestSchema.safeParse(rawBody);
  if (!parsed.success) return fail(400, "labelKey, include or homeId is invalid");
  const { tenantId, homeId, ...request } = parsed.data;
  const home = { tenantId: tenantId ?? deps.defaultTenantId, homeId };
  return changed(
    await requestLabelDocument({
      ...deps,
      ...request,
      home,
      source: await productSourceOf(deps.catalog, home),
      actor,
    }),
    deps,
    202,
  );
}

export async function handlePublishLabelDocument(
  documentId: string,
  rawBody: unknown,
  actor: string,
  deps: LabelDocumentHandlerDeps,
): Result {
  const parsed = PublishLabelDocumentRequestSchema.safeParse(rawBody);
  if (!parsed.success) return fail(400, "select at least one heading");
  // A draft may have been written before the permission ended.
  const draft = await deps.labelDocuments.getDocument(documentId);
  if (draft) {
    const [source, received] = await Promise.all([
      productSourceOf(deps.catalog, draft.home),
      deps.labelDocuments.listReceivedMaterials(draft.home),
    ]);
    const receivedIds = new Set(received.map(({ materialId }) => materialId));
    if (withdrawnSourcesOf(draft, [draft], { source, receivedIds }).length > 0) {
      return fail(400, "this draft uses material that may no longer be used");
    }
  }
  return changed(
    await publishLabelDocument({
      ...deps,
      documentId,
      ...parsed.data,
      actor,
    }),
    deps,
  );
}

export async function handleUndoLabelDocument(
  documentId: string,
  actor: string,
  deps: LabelDocumentHandlerDeps,
): Result {
  return changed(await undoLabelDocument({ ...deps, documentId, actor }), deps);
}

export async function handleDismissLabelDocument(
  documentId: string,
  actor: string,
  deps: LabelDocumentHandlerDeps,
): Result {
  return changed(await dismissLabelDocument({ ...deps, documentId, actor }), deps);
}

export async function handleConfirmLabelDocument(
  documentId: string,
  rawBody: unknown,
  actor: string,
  deps: LabelDocumentHandlerDeps,
): Result {
  const parsed = ConfirmLabelDocumentRequestSchema.safeParse(rawBody);
  if (!parsed.success) return fail(400, "version is required");
  return changed(
    await confirmLabelDocument({ ...deps, documentId, version: parsed.data.version, actor }),
    deps,
  );
}

export async function handleSaveReceivedMaterial(
  rawBody: unknown,
  actor: string,
  deps: LabelDocumentHandlerDeps,
): Result {
  const parsed = SaveReceivedMaterialRequestSchema.safeParse(rawBody);
  if (!parsed.success) return fail(400, "title, body, givenBy or givenOn is invalid");
  const { tenantId, homeId, ...material } = parsed.data;
  const home = { tenantId: tenantId ?? deps.defaultTenantId, homeId };
  const result = await saveReceivedMaterial({ ...deps, ...material, home, actor });
  return result.kind === "saved"
    ? { status: 200, body: await toView(home, deps) }
    : fail(400, result.reason);
}

export async function handleDeleteReceivedMaterial(
  materialId: string,
  rawBody: unknown,
  actor: string,
  deps: LabelDocumentHandlerDeps & { audits: AuditRepository },
): Result {
  const parsed = TaxonomyHomeQuerySchema.safeParse(rawBody);
  if (!parsed.success) return fail(400, "homeId is invalid");
  const home = {
    tenantId: parsed.data.tenantId ?? deps.defaultTenantId,
    homeId: parsed.data.homeId,
  };
  const result = await deleteReceivedMaterial({ ...deps, home, materialId, actor });
  switch (result.kind) {
    case "not_found":
      return fail(404, "material not found");
    case "rejected":
      return fail(400, result.reason);
    default:
      return { status: 200, body: await toView(home, deps) };
  }
}
