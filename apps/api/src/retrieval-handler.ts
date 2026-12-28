import {
  AnswerGapsResponseSchema,
  DeleteRegisteredDocumentRequestSchema,
  IndexKnowledgeDocumentRequestSchema,
  IndexKnowledgeDocumentResponseSchema,
  KnowledgeDocumentViewSchema,
  RegisteredDocumentsResponseSchema,
  RegisterReferenceRequestSchema,
  SearchByLabelsRequestSchema,
  SearchByLabelsResponseSchema,
  type AnswerGapsResponse,
  type IndexKnowledgeDocumentResponse,
  type RegisteredDocumentsResponse,
  type SearchByLabelsResponse,
} from "@alterock/contracts";
import {
  deleteRegisteredDocument,
  indexKnowledgeDocument,
  listRegisteredDocuments,
  mayUseProductFile,
  registerReference,
  searchDocumentsByLabels,
  searchDocumentsForInquiry,
  type AnswerDraftRepository,
  type AuditRepository,
  type IntakeWorkerRepository,
  type KnowledgeDocumentRecord,
  type KnowledgeDocumentRepository,
  type KnowledgeGenerationRepository,
  type KnowledgeHomeKey,
  type LabelSearchResult,
  type SourceOf,
  type ReadReference,
  type TaxonomyRepository,
} from "@alterock/domain";

export type RetrievalHandlerDeps = {
  documents: KnowledgeDocumentRepository;
  generations: KnowledgeGenerationRepository;
  taxonomy?: TaxonomyRepository;
  inquiries?: IntakeWorkerRepository;
  defaultTenantId: string;
  /** Without it, copies of product files count as not allowed. */
  sourceOf?: SourceOf;
  now?: string;
};

function toDocumentView(document: KnowledgeDocumentRecord) {
  return KnowledgeDocumentViewSchema.parse({
    documentId: document.documentId,
    naturalKey: document.naturalKey,
    tenantId: document.tenantId,
    homeId: document.homeId,
    generationId: document.generationId,
    title: document.title,
    labelKeys: document.labelKeys,
    shareScope: document.shareScope,
    source: document.source,
  });
}

function toSearchResponse(result: LabelSearchResult): SearchByLabelsResponse {
  return SearchByLabelsResponseSchema.parse({
    criteria: result.criteria,
    hits: result.hits.map((hit) => ({
      documentId: hit.document.documentId,
      title: hit.document.title,
      matchedLabels: hit.matchedLabels,
      score: hit.score,
      citation: hit.citation,
      shareBasis: hit.shareBasis,
    })),
  });
}

export async function handleIndexKnowledgeDocument(
  rawBody: unknown,
  deps: RetrievalHandlerDeps,
): Promise<
  | { status: 200; body: IndexKnowledgeDocumentResponse }
  | { status: 400; body: { error: string; category: string; message: string } }
> {
  const parsed = IndexKnowledgeDocumentRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: "title, labelKeys, and source.externalId are required",
      },
    };
  }

  const result = await indexKnowledgeDocument({
    tenantId: parsed.data.tenantId ?? deps.defaultTenantId,
    homeId: parsed.data.homeId,
    title: parsed.data.title,
    body: parsed.data.body,
    labelKeys: parsed.data.labelKeys,
    shareScope: parsed.data.shareScope,
    sensitivity: parsed.data.sensitivity,
    source: parsed.data.source,
    repository: deps.documents,
    generationRepository: deps.generations,
    taxonomyRepository: deps.taxonomy,
    generationId: parsed.data.generationId,
    now: deps.now,
  });

  if (result.kind === "rejected") {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: result.reason,
      },
    };
  }

  return {
    status: 200,
    body: IndexKnowledgeDocumentResponseSchema.parse({
      status: result.kind,
      document: toDocumentView(result.document),
    }),
  };
}

type RegisteredDocumentsResult =
  | { status: 200; body: RegisteredDocumentsResponse }
  | {
      status: 400 | 404 | 409;
      body: { error: string; category: string; message: string };
    };

const failure = (status: 400 | 404 | 409, error: string, message: string) => ({
  status,
  body: { error, category: error, message },
});

async function registeredDocuments(
  home: KnowledgeHomeKey,
  deps: RetrievalHandlerDeps,
): Promise<RegisteredDocumentsResult> {
  const [documents, catalog, source] = await Promise.all([
    listRegisteredDocuments({
      home,
      documents: deps.documents,
      generations: deps.generations,
    }),
    deps.taxonomy?.getActiveCatalog(home),
    deps.sourceOf?.(home) ?? null,
  ]);
  const names = new Map(
    catalog?.labels.map((label) => [label.key, label.displayName]),
  );
  return {
    status: 200,
    body: RegisteredDocumentsResponseSchema.parse({
      documents: documents.map((document) => ({
        documentId: document.documentId,
        title: document.title,
        body: document.body,
        labels: document.labelKeys.map((key) => names.get(key) ?? key),
        sourceType: document.source.type,
        url: document.source.url,
        usable:
          document.source.type !== "github" ||
          mayUseProductFile(document.source.url, source),
        updatedAt: document.updatedAt,
      })),
    }),
  };
}

export async function handleListRegisteredDocuments(
  query: { tenantId?: string; homeId?: string },
  deps: RetrievalHandlerDeps,
): Promise<RegisteredDocumentsResult> {
  return registeredDocuments(
    {
      tenantId: query.tenantId?.trim() || deps.defaultTenantId,
      homeId: query.homeId?.trim() || "_company",
    },
    deps,
  );
}

/** Questions whose latest answer says that something is missing. */
export async function handleListAnswerGaps(
  query: { tenantId?: string; homeId?: string },
  deps: {
    inquiries: IntakeWorkerRepository;
    drafts: AnswerDraftRepository;
    defaultTenantId: string;
  },
): Promise<AnswerGapsResponse> {
  const homeId = query.homeId?.trim() || "_company";
  const inquiries = (
    await deps.inquiries.listInquiries({
      tenantId: query.tenantId?.trim() || deps.defaultTenantId,
    })
  ).filter(({ productIds }) =>
    homeId === "_company" ? productIds.length === 0 : productIds.includes(homeId),
  );
  const summaries = await deps.drafts.listReviewSummaries(
    inquiries.map((inquiry) => inquiry.inquiryId),
  );
  return AnswerGapsResponseSchema.parse({
    gaps: inquiries.flatMap(({ inquiryId, issueKey, title }) => {
      const missing = (summaries.get(inquiryId)?.draft?.segments ?? [])
        .filter((segment) => segment.kind === "missing")
        .map((segment) => segment.text);
      return missing.length > 0 ? [{ inquiryId, issueKey, title, missing }] : [];
    }),
  });
}

/** Reads a page or product file at the given address and saves it as evidence. */
export async function handleRegisterReference(
  rawBody: unknown,
  deps: RetrievalHandlerDeps & {
    readReference: ReadReference;
    sourceOf: SourceOf;
  },
): Promise<RegisteredDocumentsResult> {
  const parsed = RegisterReferenceRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return failure(400, "invalid_input", "invalid_url");
  }
  const home = {
    tenantId: parsed.data.tenantId ?? deps.defaultTenantId,
    homeId: parsed.data.homeId,
  };
  const result = await registerReference({
    home,
    url: parsed.data.url,
    source: await deps.sourceOf(home),
    read: deps.readReference,
    documents: deps.documents,
    generations: deps.generations,
    now: deps.now,
  });
  return result.kind === "rejected"
    ? failure(400, "invalid_input", result.reason)
    : registeredDocuments(home, deps);
}

export async function handleDeleteRegisteredDocument(
  documentId: string,
  rawBody: unknown,
  actor: string,
  deps: RetrievalHandlerDeps & { audits: AuditRepository },
): Promise<RegisteredDocumentsResult> {
  const parsed = DeleteRegisteredDocumentRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return failure(400, "invalid_input", "expectedUpdatedAt is required");
  }
  // Ids are UUIDs in the database, which rejects any other text.
  if (!/^[0-9a-f-]{36}$/i.test(documentId)) {
    return failure(404, "not_found", "document not found");
  }
  const result = await deleteRegisteredDocument({
    documentId,
    expectedUpdatedAt: parsed.data.expectedUpdatedAt,
    actor,
    documents: deps.documents,
    generations: deps.generations,
    audits: deps.audits,
    now: deps.now,
  });
  switch (result.kind) {
    case "not_found":
      return failure(404, "not_found", "document not found");
    case "rejected":
      return failure(400, "invalid_input", result.reason);
    case "conflict":
      return failure(409, "conflict", result.reason);
    case "deleted":
      return registeredDocuments(result.document, deps);
  }
}

export async function handleSearchByLabels(
  rawBody: unknown,
  deps: RetrievalHandlerDeps,
): Promise<
  | { status: 200; body: SearchByLabelsResponse }
  | { status: 400; body: { error: string; category: string; message: string } }
> {
  const parsed = SearchByLabelsRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: "labelKeys must contain at least one key",
      },
    };
  }

  const result = await searchDocumentsByLabels({
    tenantId: parsed.data.tenantId ?? deps.defaultTenantId,
    homeId: parsed.data.homeId,
    labelKeys: parsed.data.labelKeys,
    limit: parsed.data.limit,
    generationId: parsed.data.generationId,
    repository: deps.documents,
    generationRepository: deps.generations,
    taxonomyRepository: deps.taxonomy,
    sourceOf: deps.sourceOf,
  });

  if ("kind" in result) {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: result.reason,
      },
    };
  }

  return { status: 200, body: toSearchResponse(result) };
}

export async function handleSearchForInquiry(
  inquiryId: string,
  deps: RetrievalHandlerDeps,
  query?: { homeId?: string; limit?: string },
): Promise<
  | { status: 200; body: SearchByLabelsResponse }
  | {
      status: 400 | 404 | 409;
      body: { error: string; category: string; message: string };
    }
> {
  if (!deps.inquiries) {
    return {
      status: 400,
      body: {
        error: "unavailable",
        category: "unavailable",
        message: "inquiry repository is not configured",
      },
    };
  }
  if (!inquiryId) {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: "inquiryId is required",
      },
    };
  }

  const limit = query?.limit ? Number(query.limit) : undefined;
  if (query?.limit && (!Number.isFinite(limit) || (limit ?? 0) <= 0)) {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: "limit must be a positive number",
      },
    };
  }

  const result = await searchDocumentsForInquiry({
    inquiryId,
    inquiryRepository: deps.inquiries,
    documentRepository: deps.documents,
    generationRepository: deps.generations,
    taxonomyRepository: deps.taxonomy,
    sourceOf: deps.sourceOf,
    homeId: query?.homeId,
    limit,
  });

  if ("kind" in result) {
    if (result.kind === "not_found") {
      return {
        status: 404,
        body: {
          error: "not_found",
          category: "not_found",
          message: `inquiry not found: ${result.inquiryId}`,
        },
      };
    }
    if (result.kind === "not_confirmed") {
      return {
        status: 409,
        body: {
          error: "not_confirmed",
          category: "conflict",
          message: `inquiry labels are not confirmed: ${result.inquiry.labelConfirmationStatus}`,
        },
      };
    }
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: result.reason,
      },
    };
  }

  return { status: 200, body: toSearchResponse(result) };
}
