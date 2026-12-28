import type {
  KnowledgeGenerationRepository,
  KnowledgeHomeKey,
} from "../knowledge/types.js";
import {
  indexKnowledgeDocument,
  type IndexKnowledgeDocumentResult,
} from "./index-knowledge-document.js";
import { REFERENCE_MAX_CHARS } from "./search-documents-by-labels.js";
import type { KnowledgeDocumentRepository } from "./types.js";

export type ReferenceRejection =
  | "invalid_url"
  /** Not one of the listed official sites. */
  | "host_not_listed"
  /** A GitHub address that is not a file of this product's repository. */
  | "not_product_file"
  | "unreadable";

export type ReadReference = (input: {
  url: string;
  /** The product's own repository, when it has one. */
  repository: string | null;
}) => Promise<
  | { kind: "read"; type: "web" | "github"; url: string; title: string; text: string }
  | { kind: "rejected"; reason: ReferenceRejection }
>;

/**
 * Saves a page as evidence that any inquiry may use. It has no labels: the
 * inquiry is read first, and only pages that help are used. Registering the
 * same address again replaces the text with the current one.
 */
export async function registerReference(input: {
  home: KnowledgeHomeKey;
  url: string;
  repository: string | null;
  read: ReadReference;
  documents: KnowledgeDocumentRepository;
  generations: KnowledgeGenerationRepository;
  now?: string;
}): Promise<
  | Exclude<IndexKnowledgeDocumentResult, { kind: "rejected" }>
  | { kind: "rejected"; reason: string }
> {
  const page = await input.read({
    url: input.url.trim(),
    repository: input.repository,
  });
  if (page.kind === "rejected") return page;
  return indexKnowledgeDocument({
    ...input.home,
    title: page.title,
    body: page.text.slice(0, REFERENCE_MAX_CHARS),
    labelKeys: [],
    source: { type: page.type, externalId: page.url, url: page.url },
    repository: input.documents,
    generationRepository: input.generations,
    now: input.now,
  });
}
