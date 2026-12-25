import {
  IndexKnowledgeDocumentRequestSchema,
  IndexKnowledgeDocumentResponseSchema,
  KnowledgeDocumentViewSchema,
  SearchByLabelsRequestSchema,
  SearchByLabelsResponseSchema,
  type IndexKnowledgeDocumentResponse,
  type SearchByLabelsResponse,
} from "@alterock/contracts";
import {
  indexKnowledgeDocument,
  searchDocumentsByLabels,
  searchDocumentsForInquiry,
  type IntakeWorkerRepository,
  type KnowledgeDocumentRecord,
  type KnowledgeDocumentRepository,
  type KnowledgeGenerationRepository,
  type LabelSearchResult,
  type TaxonomyRepository,
} from "@alterock/domain";

export type RetrievalHandlerDeps = {
  documents: KnowledgeDocumentRepository;
  generations: KnowledgeGenerationRepository;
  taxonomy?: TaxonomyRepository;
  inquiries?: IntakeWorkerRepository;
  defaultTenantId: string;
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
