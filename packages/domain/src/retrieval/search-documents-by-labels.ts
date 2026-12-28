import { mayUseProductFile, type ProductSource } from "../catalog/product-source-access.js";
import { ensureKnowledgeGeneration } from "../knowledge/ensure-knowledge-generation.js";
import type { KnowledgeGenerationRepository, KnowledgeHomeKey } from "../knowledge/types.js";
import type { InquiryRecord, IntakeWorkerRepository } from "../intake/types.js";
import { loadTaxonomyKeyCanonicalizer } from "../taxonomy/resolve-active-key.js";
import type { TaxonomyRepository } from "../taxonomy/types.js";
import type {
  DocumentShareBasis,
  KnowledgeDocumentRecord,
  KnowledgeDocumentRepository,
  LabelSearchCriteria,
  LabelSearchHit,
  LabelSearchResult,
} from "./types.js";
import { similarityScore, tokenizeForSimilarity } from "./word-similarity.js";

/** What may be read of a product now, or null. */
export type SourceOf = (home: KnowledgeHomeKey) => Promise<ProductSource | null>;

const COMPANY_HOME = "_company";
const DEFAULT_LIMIT = 20;
const EVIDENCE_MAX_CHARS = 1200;
/** A page is used only when it was picked for the inquiry, so it may be longer. */
export const REFERENCE_MAX_CHARS = 6000;
const MAX_REFERENCES = 30;

function excerpt(body: string, max = 180): string {
  const normalized = body.replace(/\s+/g, " ").trim();
  if (normalized.length <= max) {
    return normalized;
  }
  return `${normalized.slice(0, max - 1)}…`;
}

/** A page any inquiry may use. Label search does not find it. */
export function isReferenceHit(hit: LabelSearchHit): boolean {
  return hit.matchedLabels.length === 0;
}

/** Longer text for draft composers. Confidential documents stay at the excerpt. */
export function evidenceTextForHit(hit: LabelSearchHit): string {
  return hit.document.sensitivity === "confidential"
    ? hit.citation.excerpt
    : excerpt(
        hit.document.body,
        isReferenceHit(hit) ? REFERENCE_MAX_CHARS : EVIDENCE_MAX_CHARS,
      );
}

/** As much of a labelled document as the AI may be sent. */
export function labelledEvidenceText(document: KnowledgeDocumentRecord): string {
  return document.sensitivity === "confidential"
    ? excerpt(document.body)
    : excerpt(document.body, EVIDENCE_MAX_CHARS);
}

/** Best first. The language is fixed: servers of another one ordered differently. */
function compareHits(a: LabelSearchHit, b: LabelSearchHit): number {
  return (
    b.score - a.score || a.document.title.localeCompare(b.document.title, "ja")
  );
}

/** Which hits are cut off depends on the question, not on the first letters of titles. */
function closestFirst(hits: LabelSearchHit[], queryText: string): LabelSearchHit[] {
  const query = tokenizeForSimilarity(queryText);
  return hits
    .map((hit) => ({
      hit,
      closeness: similarityScore(
        query,
        tokenizeForSimilarity(
          `${hit.document.title}\n${hit.document.body.slice(0, EVIDENCE_MAX_CHARS)}`,
        ),
      ),
    }))
    .sort(
      (a, b) =>
        b.hit.score - a.hit.score ||
        b.closeness - a.closeness ||
        compareHits(a.hit, b.hit),
    )
    .map(({ hit }) => hit);
}

export function resolveDocumentShareVisibility(input: {
  viewerTenantId: string;
  document: KnowledgeDocumentRecord;
}): DocumentShareBasis | null {
  if (input.document.tenantId !== input.viewerTenantId) {
    return null;
  }
  if (input.document.shareScope !== "company") {
    return null;
  }
  return {
    scope: "company",
    reason: "company_share_default",
  };
}

/**
 * Pages of official sites registered for the whole company. Any product may use
 * them, because they are public and say nothing about another product. Nothing
 * else of the company home is shared.
 */
async function listCompanyPages(
  input: {
    repository: KnowledgeDocumentRepository;
    generationRepository: KnowledgeGenerationRepository;
  },
  tenantId: string,
): Promise<KnowledgeDocumentRecord[]> {
  const home = { tenantId, homeId: COMPANY_HOME };
  const generation = await input.generationRepository.getActiveGeneration(
    home,
    "label_index",
  );
  if (!generation) return [];
  const documents = await input.repository.listVisibleDocuments({
    ...home,
    generationId: generation.generationId,
  });
  return documents.filter(
    ({ source, labelKeys }) => source.type === "web" && labelKeys.length === 0,
  );
}

export async function searchDocumentsByLabels(input: {
  tenantId: string;
  labelKeys: string[];
  homeId?: string;
  limit?: number;
  generationId?: string;
  /** Skip the document that came from this source (e.g. the inquiry itself). */
  excludeExternalId?: string;
  /** Adds reference pages after the label hits, with no matched label. */
  includeReferences?: boolean;
  /** Decides which hits stay when the labels hold more than the limit. */
  queryText?: string;
  repository: KnowledgeDocumentRepository;
  generationRepository: KnowledgeGenerationRepository;
  /** When set, merged label keys match their surviving key. */
  taxonomyRepository?: TaxonomyRepository;
  /** Without it, no copy of a product file is found. */
  sourceOf?: SourceOf;
}): Promise<LabelSearchResult | { kind: "rejected"; reason: string }> {
  if (!input.tenantId?.trim()) {
    return { kind: "rejected", reason: "tenantId is required" };
  }
  const requestedKeys = input.labelKeys
    .map((key) => key.trim())
    .filter((key) => key.length > 0);
  if (requestedKeys.length === 0) {
    return { kind: "rejected", reason: "at least one labelKey is required" };
  }

  const homeId = input.homeId?.trim() || undefined;
  const home = {
    tenantId: input.tenantId.trim(),
    homeId: homeId ?? COMPANY_HOME,
  };
  const requestedGenerationId = input.generationId?.trim();
  const [canonicalKey, generation] = await Promise.all([
    loadTaxonomyKeyCanonicalizer({
      home,
      repository: input.taxonomyRepository,
    }),
    requestedGenerationId
      ? input.generationRepository.getGeneration(requestedGenerationId)
      : ensureKnowledgeGeneration({
          home,
          repository: input.generationRepository,
        }).then((ensured) => ensured.generation),
  ]);
  if (!generation) {
    return {
      kind: "rejected",
      reason: `generation not found: ${requestedGenerationId}`,
    };
  }
  const { generationId } = generation;
  const labelKeys = [...new Set(requestedKeys.map(canonicalKey))];

  const limit = Math.max(1, Math.min(input.limit ?? DEFAULT_LIMIT, 100));
  const criteria: LabelSearchCriteria = {
    mode: "label_any",
    tenantId: input.tenantId.trim(),
    homeId,
    generationId,
    labelKeys,
    limit,
  };

  const [ownDocuments, companyPages] = await Promise.all([
    input.repository.listVisibleDocuments({
      tenantId: criteria.tenantId,
      homeId: criteria.homeId,
      generationId,
    }),
    input.includeReferences && home.homeId !== COMPANY_HOME
      ? listCompanyPages(input, home.tenantId)
      : [],
  ]);
  const own = new Set(ownDocuments.map((document) => document.source.url));
  const candidates = [
    ...ownDocuments,
    ...companyPages.filter((page) => !own.has(page.source.url)),
  ];

  // Asked on every search: a copy is no evidence once the permission ended.
  const source = candidates.some((document) => document.source.type === "github")
    ? ((await input.sourceOf?.(home)) ?? null)
    : null;

  const hits: LabelSearchHit[] = [];
  const references: LabelSearchHit[] = [];
  for (const document of candidates) {
    if (
      input.excludeExternalId &&
      document.source.externalId === input.excludeExternalId
    ) {
      continue;
    }
    if (
      document.source.type === "github" &&
      !mayUseProductFile(document.source.url, source)
    ) {
      continue;
    }
    const shareBasis = resolveDocumentShareVisibility({
      viewerTenantId: criteria.tenantId,
      document,
    });
    if (!shareBasis) {
      continue;
    }
    const matchedLabels = [
      ...new Set(document.labelKeys.map(canonicalKey)),
    ].filter((key) => labelKeys.includes(key));
    const isReference = document.labelKeys.length === 0;
    if (matchedLabels.length === 0 && !(isReference && input.includeReferences)) {
      continue;
    }
    (isReference ? references : hits).push({
      document,
      matchedLabels,
      score: matchedLabels.length / labelKeys.length,
      citation: {
        documentId: document.documentId,
        title: document.title,
        source: { ...document.source },
        excerpt: excerpt(document.body),
      },
      shareBasis,
    });
  }

  hits.sort(compareHits);
  const ordered =
    input.queryText && hits.length > limit
      ? closestFirst(hits, input.queryText)
      : hits;

  return {
    criteria,
    hits: [...ordered.slice(0, limit), ...references.slice(0, MAX_REFERENCES)],
  };
}

export async function searchDocumentsForInquiry(input: {
  inquiryId: string;
  inquiryRepository: IntakeWorkerRepository;
  documentRepository: KnowledgeDocumentRepository;
  generationRepository: KnowledgeGenerationRepository;
  taxonomyRepository?: TaxonomyRepository;
  sourceOf?: SourceOf;
  homeId?: string;
  generationId?: string;
  limit?: number;
}): Promise<
  | LabelSearchResult
  | { kind: "rejected"; reason: string }
  | { kind: "not_found"; inquiryId: string }
  | { kind: "not_confirmed"; inquiry: InquiryRecord }
> {
  const inquiry = await input.inquiryRepository.getInquiry(input.inquiryId);
  if (!inquiry) {
    return { kind: "not_found", inquiryId: input.inquiryId };
  }
  if (
    inquiry.labelConfirmationStatus !== "confirmed" ||
    inquiry.state !== "labels_confirmed"
  ) {
    return { kind: "not_confirmed", inquiry };
  }
  const labelKeys = inquiry.labels.map((label) => label.labelKey);
  return searchDocumentsByLabels({
    tenantId: inquiry.tenantId,
    labelKeys,
    homeId: input.homeId ?? inquiry.productIds[0] ?? "_company",
    generationId: input.generationId,
    limit: input.limit,
    excludeExternalId: inquiry.inquiryId,
    includeReferences: true,
    queryText: `${inquiry.title}\n${inquiry.body}`,
    repository: input.documentRepository,
    generationRepository: input.generationRepository,
    taxonomyRepository: input.taxonomyRepository,
    sourceOf: input.sourceOf,
  });
}
