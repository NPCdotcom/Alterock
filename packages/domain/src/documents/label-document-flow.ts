import { isPathCovered, type ProductSource } from "../catalog/product-source-access.js";
import type { IntakeWorkerRepository } from "../intake/types.js";
import { ensureKnowledgeGeneration } from "../knowledge/ensure-knowledge-generation.js";
import type { KnowledgeGenerationRepository } from "../knowledge/types.js";
import { knowledgeDocumentNaturalKey } from "../retrieval/index-knowledge-document.js";
import type { KnowledgeDocumentRepository } from "../retrieval/types.js";
import { ensureTaxonomyCatalog } from "../taxonomy/ensure-taxonomy-catalog.js";
import { listHomeInquiries } from "../taxonomy/taxonomy-proposals.js";
import type { TaxonomyHomeKey, TaxonomyRepository } from "../taxonomy/types.js";
import { MAX_SECTION_CHARS, sectionBody } from "./check-label-document.js";
import {
  canHaveLabelDocument,
  questionsHash,
  questionsOfLabel,
  type LabeledInquiry,
} from "./collect-label-materials.js";
import { draftLabelDocument } from "./draft-label-document.js";
import type {
  KnowledgeDocumentInput,
  LabelDocumentRecord,
  LabelDocumentRepository,
  PublishedSection,
} from "./store-types.js";
import type { LabelDocumentWriter, ProductSourceReader } from "./types.js";

const LEASE_MS = 5 * 60_000;
/** A stopped worker is retried once; the AI is billed for every attempt. */
const MAX_ATTEMPTS = 2;

export type LabelDocumentDeps = {
  labelDocuments: LabelDocumentRepository;
  taxonomy: TaxonomyRepository;
  inquiries: IntakeWorkerRepository;
  documents: KnowledgeDocumentRepository;
  generations: KnowledgeGenerationRepository;
};

/**
 * Answers people confirmed: entered by hand, or approved in this tool and kept
 * as knowledge. Documents the AI wrote are never used, so errors cannot spread.
 */
export async function listConfirmedAnswers(
  home: TaxonomyHomeKey,
  deps: Pick<LabelDocumentDeps, "labelDocuments" | "documents" | "generations">,
): Promise<Map<string, string>> {
  const [entered, generation] = await Promise.all([
    deps.labelDocuments.listReferenceAnswers(home),
    deps.generations.getActiveGeneration(home, "label_index"),
  ]);
  const answers = new Map(entered.map((item) => [item.inquiryId, item.answer]));
  const documents = generation
    ? await deps.documents.listVisibleDocuments({
        ...home,
        generationId: generation.generationId,
      })
    : [];
  for (const { source, body } of documents) {
    if (source.type === "backlog" && source.externalId) {
      answers.set(source.externalId, body.split("\n\n質問: ")[0]!);
    }
  }
  return answers;
}

/** Why these files may not be read, or null when they may. */
function readRefusal(include: string[], source: ProductSource | null): string | null {
  if (include.length === 0) return null;
  if (!source) return "reading files of this product is not allowed";
  const outside = include.filter((path) => !isPathCovered(path, source.paths));
  return outside.length > 0 ? `not allowed to read: ${outside.join(", ")}` : null;
}

export type RunLabelDocumentResult =
  | { kind: "idle" }
  | { kind: "lost"; documentId: string }
  | { kind: "ready" | "failed"; document: LabelDocumentRecord };

/** Worker step: takes one waiting request and writes the draft. Publishes nothing. */
export async function runNextLabelDocument(
  input: LabelDocumentDeps & {
    writer: LabelDocumentWriter | null;
    reader: ProductSourceReader;
    /** What may be read of this product now, or null. */
    sourceOf: (home: TaxonomyHomeKey) => Promise<ProductSource | null>;
    clock?: () => string;
  },
): Promise<RunLabelDocumentResult> {
  const clock = input.clock ?? (() => new Date().toISOString());
  const startedAt = clock();
  const waiting = await input.labelDocuments.findWaitingDocument(startedAt);
  if (!waiting) {
    return { kind: "idle" };
  }
  const { documentId, home, labelKey } = waiting;
  const giveUp = waiting.attempts >= MAX_ATTEMPTS;
  const claimed = await input.labelDocuments.updateDocument({
    documentId,
    fromVersion: waiting.version,
    update: giveUp
      ? { state: "failed", error: "worker stopped before finishing" }
      : {
          state: "running",
          attempts: waiting.attempts + 1,
          leaseUntil: new Date(Date.parse(startedAt) + LEASE_MS).toISOString(),
        },
    now: startedAt,
  });
  if (!claimed) {
    return { kind: "lost", documentId };
  }
  if (giveUp) {
    return { kind: "failed", document: claimed };
  }

  let update: Parameters<LabelDocumentRepository["updateDocument"]>[0]["update"];
  try {
    if (!input.writer) {
      throw new Error("azure openai is not configured");
    }
    const [{ catalog }, inquiries, answers, source] = await Promise.all([
      ensureTaxonomyCatalog({ home, repository: input.taxonomy }),
      listHomeInquiries(home, input.inquiries),
      listConfirmedAnswers(home, input),
      claimed.include.length > 0 ? input.sourceOf(home) : null,
    ]);
    const label = catalog.labels.find((item) => item.key === labelKey);
    if (label?.status !== "active") {
      throw new Error("the label is no longer in use");
    }
    // Asked again here: the permission may have ended while the request waited.
    const refusal = readRefusal(claimed.include, source);
    if (refusal) {
      throw new Error(refusal);
    }
    const receivedIds = claimed.receivedIds ?? [];
    const receivedNow = async () => {
      const all = receivedIds.length > 0 ? await input.labelDocuments.listReceivedMaterials(home) : [];
      const chosen = all.filter((item) => receivedIds.includes(item.materialId));
      if (chosen.length < receivedIds.length) {
        throw new Error("received material was deleted");
      }
      return chosen;
    };
    const result = await draftLabelDocument({
      received: await receivedNow(),
      label,
      inquiries,
      answers,
      excludedInquiryIds: claimed.excludedInquiryIds,
      source: source
        ? {
            config: {
              repository: source.repository,
              commit: await input.reader.latestCommit(source.repository),
              include: claimed.include,
            },
            reader: input.reader,
          }
        : undefined,
      writer: input.writer,
    });
    if (result.kind === "rejected") {
      throw new Error(result.reason);
    }
    // And again: writing takes a while, and what it wrote quotes the files.
    if (source) {
      const now = await input.sourceOf(home);
      const ended =
        now?.repository === source.repository
          ? readRefusal(claimed.include, now)
          : "reading files of this product is no longer allowed";
      if (ended) {
        throw new Error(ended);
      }
    }
    await receivedNow();
    const { questions, materials, notes } = result.materials;
    update = {
      state: "ready",
      draft: result.draft,
      questions: questions.map(({ ref, inquiryId, title }) => ({ ref, inquiryId, title })),
      materials: materials.map(({ text: _text, ...material }) => material),
      notes,
      questionsHash: questionsHash(questions, answers),
      inputHash: result.inputHash,
      commit: result.commit,
      taxonomyVersionId: catalog.version.taxonomyVersionId,
      model: result.model,
      promptVersion: result.promptVersion,
    };
  } catch (error) {
    update = {
      state: "failed",
      error: error instanceof Error ? error.message : "unknown error",
    };
  }
  const document = await input.labelDocuments.updateDocument({
    documentId,
    fromVersion: claimed.version,
    update,
    now: clock(),
  });
  return document
    ? { kind: document.state === "ready" ? "ready" : "failed", document }
    : { kind: "lost", documentId };
}

export type ChangeLabelDocumentResult =
  | { kind: "done"; document: LabelDocumentRecord }
  | { kind: "not_found" }
  /** It changed since it was shown. */
  | { kind: "conflict"; reason: string }
  | { kind: "rejected"; reason: string };

export async function requestLabelDocument(
  input: LabelDocumentDeps & {
    home: TaxonomyHomeKey;
    labelKey: string;
    include: string[];
    /** What may be read of this product now, or null. */
    source: ProductSource | null;
    excludedInquiryIds: string[];
    receivedIds?: string[];
    actor: string;
    now?: string;
  },
): Promise<ChangeLabelDocumentResult> {
  const { home, labelKey } = input;
  const { catalog } = await ensureTaxonomyCatalog({ home, repository: input.taxonomy });
  const label = catalog.labels.find((item) => item.key === labelKey);
  if (label?.status !== "active" || !canHaveLabelDocument(labelKey)) {
    return { kind: "rejected", reason: "this label cannot have a document" };
  }
  const refusal = readRefusal(input.include, input.source);
  if (refusal) {
    return { kind: "rejected", reason: refusal };
  }
  const receivedIds = [...new Set(input.receivedIds)];
  if (receivedIds.length > 0) {
    const known = await input.labelDocuments.listReceivedMaterials(home);
    if (receivedIds.some((id) => !known.some((item) => item.materialId === id))) {
      return { kind: "conflict", reason: "received material was deleted" };
    }
  }
  const { document } = await input.labelDocuments.createDocument({
    home,
    labelKey,
    include: input.include,
    excludedInquiryIds: input.excludedInquiryIds,
    receivedIds,
    createdBy: input.actor,
    now: input.now ?? new Date().toISOString(),
  });
  return { kind: "done", document };
}

/** One entry per heading, so search never cuts a heading off. */
async function searchEntries(
  document: LabelDocumentRecord,
  sections: PublishedSection[],
  generations: KnowledgeGenerationRepository,
): Promise<KnowledgeDocumentInput[]> {
  // Retired indexes get the same entries: going back to one must not bring
  // withdrawn text back.
  const all = await generations.listGenerations(document.home, "label_index");
  return all.flatMap(({ generationId }) =>
    sections.map((section) => {
      const externalId = `${document.labelKey}/${document.documentId}/${section.sectionId}`;
      return {
        naturalKey: knowledgeDocumentNaturalKey({
          ...document.home,
          generationId,
          sourceType: "generated",
          externalId,
        }),
        ...document.home,
        generationId,
        title: section.heading,
        body: section.body,
        labelKeys: [document.labelKey],
        shareScope: "company" as const,
        sensitivity: "internal" as const,
        source: { type: "generated" as const, externalId, title: section.heading },
      };
    }),
  );
}

/** Everything search finds of this document, in every index. */
export async function publishedNaturalKeys(
  document: LabelDocumentRecord,
  generations: KnowledgeGenerationRepository,
): Promise<string[]> {
  const entries = await searchEntries(document, document.published, generations);
  return entries.map((entry) => entry.naturalKey);
}

const CONFLICT = {
  kind: "conflict" as const,
  reason: "the document changed after it was shown",
};

/** Publishes only the headings a person selected or kept, replacing the earlier version. */
export async function publishLabelDocument(
  input: Pick<LabelDocumentDeps, "labelDocuments" | "generations"> & {
    documentId: string;
    sections: Array<{ sectionId: string; heading: string; body: string }>;
    /** The published version the person saw, and the headings to carry over. */
    replaces?: { documentId: string; keepSectionIds: string[] };
    actor: string;
    now?: string;
  },
): Promise<ChangeLabelDocumentResult> {
  const now = input.now ?? new Date().toISOString();
  const document = await input.labelDocuments.getDocument(input.documentId);
  if (!document) {
    return { kind: "not_found" };
  }
  if (document.state !== "ready" || !document.draft) {
    return CONFLICT;
  }
  const published: PublishedSection[] = [];
  for (const { sectionId, heading, body } of input.sections) {
    const draft = document.draft.sections.find((_, index) => `s${index + 1}` === sectionId);
    if (!draft || published.some((section) => section.sectionId === sectionId)) {
      return { kind: "rejected", reason: "select headings of this document" };
    }
    if (!heading.trim() || !body.trim() || body.trim().length > MAX_SECTION_CHARS) {
      return { kind: "rejected", reason: `write 1 to ${MAX_SECTION_CHARS} characters` };
    }
    const edited = body.trim() !== sectionBody(draft);
    if (draft.problems.length > 0 && !edited) {
      return { kind: "rejected", reason: `correct this heading first: ${draft.heading}` };
    }
    published.push({ sectionId, heading: heading.trim(), body: body.trim(), edited });
  }
  if (published.length === 0) {
    return { kind: "rejected", reason: "select at least one heading" };
  }
  const current = (await input.labelDocuments.listDocuments(document.home)).find(
    (item) => item.labelKey === document.labelKey && item.state === "published",
  );
  if (current?.documentId !== input.replaces?.documentId) {
    return CONFLICT;
  }
  const keep = new Set(input.replaces?.keepSectionIds);
  const kept = (current?.published ?? []).filter((section) => keep.has(section.sectionId));
  if (kept.length !== keep.size) {
    return { kind: "rejected", reason: "keep only headings that are published now" };
  }
  // Renumbered: ids of the earlier version may equal ids of this draft.
  published.push(...kept.map((section, index) => ({ ...section, sectionId: `k${index + 1}` })));
  await ensureKnowledgeGeneration({ home: document.home, repository: input.generations, now });
  const switched = await input.labelDocuments.switchPublished({
    retire: current && {
      documentId: current.documentId,
      fromVersion: current.version,
      update: {
        state: "superseded",
        events: [...current.events, { action: "superseded", actor: input.actor, at: now }],
      },
    },
    publish: {
      documentId: document.documentId,
      fromVersion: document.version,
      update: {
        state: "published",
        published,
        events: [...document.events, { action: "published", actor: input.actor, at: now }],
      },
    },
    removeNaturalKeys: current
      ? await publishedNaturalKeys(current, input.generations)
      : [],
    add: await searchEntries(document, published, input.generations),
    now,
  });
  return switched
    ? { kind: "done", document: (await input.labelDocuments.getDocument(document.documentId))! }
    : CONFLICT;
}

/** Takes the published version back and restores the one before it, if any. */
export async function undoLabelDocument(
  input: Pick<LabelDocumentDeps, "labelDocuments" | "generations"> & {
    documentId: string;
    actor: string;
    now?: string;
  },
): Promise<ChangeLabelDocumentResult> {
  const now = input.now ?? new Date().toISOString();
  const current = await input.labelDocuments.getDocument(input.documentId);
  if (!current) {
    return { kind: "not_found" };
  }
  if (current.state !== "published") {
    return CONFLICT;
  }
  const previous = (await input.labelDocuments.listDocuments(current.home))
    .filter((item) => item.labelKey === current.labelKey && item.state === "superseded")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const switched = await input.labelDocuments.switchPublished({
    retire: {
      documentId: current.documentId,
      fromVersion: current.version,
      update: {
        state: "withdrawn",
        events: [...current.events, { action: "withdrawn", actor: input.actor, at: now }],
      },
    },
    publish: previous && {
      documentId: previous.documentId,
      fromVersion: previous.version,
      update: {
        state: "published",
        events: [...previous.events, { action: "restored", actor: input.actor, at: now }],
      },
    },
    removeNaturalKeys: await publishedNaturalKeys(current, input.generations),
    add: previous
      ? await searchEntries(previous, previous.published, input.generations)
      : [],
    now,
  });
  return switched
    ? { kind: "done", document: (await input.labelDocuments.getDocument(current.documentId))! }
    : CONFLICT;
}

export async function dismissLabelDocument(input: {
  labelDocuments: LabelDocumentRepository;
  documentId: string;
  actor: string;
  now?: string;
}): Promise<ChangeLabelDocumentResult> {
  const now = input.now ?? new Date().toISOString();
  const document = await input.labelDocuments.getDocument(input.documentId);
  if (!document) {
    return { kind: "not_found" };
  }
  const dismissed =
    document.state === "ready"
      ? await input.labelDocuments.updateDocument({
          documentId: document.documentId,
          fromVersion: document.version,
          update: {
            state: "dismissed",
            events: [...document.events, { action: "dismissed", actor: input.actor, at: now }],
          },
          now,
        })
      : null;
  return dismissed ? { kind: "done", document: dismissed } : CONFLICT;
}

/** A person read the published text again and it is still right. */
export async function confirmLabelDocument(input: {
  labelDocuments: LabelDocumentRepository;
  documentId: string;
  /** What the person saw, including which files had changed. */
  version: number;
  actor: string;
  now?: string;
}): Promise<ChangeLabelDocumentResult> {
  const now = input.now ?? new Date().toISOString();
  const document = await input.labelDocuments.getDocument(input.documentId);
  if (!document) {
    return { kind: "not_found" };
  }
  if (document.state !== "published" || document.version !== input.version) {
    return CONFLICT;
  }
  const confirmed = await input.labelDocuments.updateDocument({
    documentId: document.documentId,
    fromVersion: document.version,
    update: {
      confirmedCommit: document.sourceCheck?.commit ?? document.confirmedCommit,
      sourceCheck: document.sourceCheck && { ...document.sourceCheck, changed: [] },
      events: [...document.events, { action: "confirmed", actor: input.actor, at: now }],
    },
    now,
  });
  return confirmed ? { kind: "done", document: confirmed } : CONFLICT;
}

/** True when the questions or answers changed after the document was written. */
export function isLabelDocumentOutdated(
  document: LabelDocumentRecord,
  inquiries: LabeledInquiry[],
  answers: ReadonlyMap<string, string>,
): boolean {
  const questions = questionsOfLabel(
    document.labelKey,
    inquiries,
    document.excludedInquiryIds,
  );
  return questionsHash(questions, answers) !== document.questionsHash;
}
