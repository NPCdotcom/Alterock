import { createHash } from "node:crypto";
import { appendAuditRecord } from "../audit/append-audit-record.js";
import type { AuditRepository } from "../audit/types.js";
import { mayUseProductFile, type ProductSource } from "../catalog/product-source-access.js";
import type { KnowledgeGenerationRepository } from "../knowledge/types.js";
import {
  deleteRegisteredDocument,
  listRegisteredDocuments,
} from "../retrieval/registered-documents.js";
import type { KnowledgeDocumentRepository } from "../retrieval/types.js";
import type { TaxonomyHomeKey } from "../taxonomy/types.js";
import { publishedNaturalKeys } from "./label-document-flow.js";
import type {
  LabelDocumentRecord,
  LabelDocumentRepository,
  LabelDocumentState,
} from "./store-types.js";

type Deps = {
  documents: KnowledgeDocumentRepository;
  generations: KnowledgeGenerationRepository;
  labelDocuments: LabelDocumentRepository;
};

/** Something kept here with text of files we may no longer read, or of deleted materials. */
export type WithdrawnProductText = {
  kind: "copy" | "label_document";
  documentId: string;
  /** What the person saw. A changed document is not deleted. */
  version: string;
  /** File name, or the key of the label. */
  title: string;
  /** Addresses of the files. */
  urls: string[];
  /** Titles of deleted received materials it was written from. */
  received: string[];
  /** Only for label documents. */
  state?: LabelDocumentState;
};

type Source = LabelDocumentRecord["materials"][number];

/**
 * Files and received materials whose text a label document may hold. Headings kept from an earlier
 * version ("k1") do not say what they quote, so all of them count.
 */
export function sourcesOf(
  document: LabelDocumentRecord,
  all: LabelDocumentRecord[],
): Source[] {
  const kept = document.published.some(({ sectionId }) => sectionId.startsWith("k"));
  const sources = kept
    ? all.filter(
        (item) =>
          item.documentId === document.documentId ||
          (item.labelKey === document.labelKey &&
            item.createdAt <= document.createdAt &&
            item.events.some(({ action }) => action === "published")),
      )
    : [document];
  const found = sources
    .flatMap(({ materials }) => materials)
    .filter(({ kind }) => kind !== "answer");
  return [...new Map(found.map((item) => [item.materialId ?? item.url, item])).values()];
}

/** Those of them whose text may not be used any more. */
export function withdrawnSourcesOf(
  document: LabelDocumentRecord,
  all: LabelDocumentRecord[],
  allowed: { source: ProductSource | null; receivedIds: ReadonlySet<string> },
): Source[] {
  return sourcesOf(document, all).filter(({ kind, url, materialId }) =>
    kind === "file"
      ? !mayUseProductFile(url, allowed.source)
      : !allowed.receivedIds.has(materialId ?? ""),
  );
}

export async function listWithdrawnProductText(
  input: Deps & { home: TaxonomyHomeKey; source: ProductSource | null },
): Promise<WithdrawnProductText[]> {
  const [registered, labelDocuments, received] = await Promise.all([
    listRegisteredDocuments(input),
    input.labelDocuments.listDocuments(input.home),
    input.labelDocuments.listReceivedMaterials(input.home),
  ]);
  const allowed = {
    source: input.source,
    receivedIds: new Set(received.map(({ materialId }) => materialId)),
  };
  return [
    ...registered
      .filter(
        ({ source }) =>
          source.type === "github" && !mayUseProductFile(source.url, input.source),
      )
      .map(({ documentId, updatedAt, title, source }) => ({
        kind: "copy" as const,
        documentId,
        version: updatedAt,
        title,
        urls: source.url ? [source.url] : [],
        received: [],
      })),
    ...labelDocuments.flatMap((document) => {
      const hasText = document.draft !== undefined || document.published.length > 0;
      const sources = hasText
        ? withdrawnSourcesOf(document, labelDocuments, allowed)
        : [];
      return sources.length === 0
        ? []
        : [
            {
              kind: "label_document" as const,
              documentId: document.documentId,
              version: String(document.version),
              title: document.labelKey,
              urls: sources.flatMap(({ url }) => url ?? []),
              received: sources
                .filter(({ kind }) => kind === "received")
                .map(({ title }) => title),
              state: document.state,
            },
          ];
    }),
  ];
}

export type DeleteWithdrawnProductTextResult =
  | { kind: "deleted" }
  | { kind: "conflict"; reason: string }
  | { kind: "rejected"; reason: string };

const CONFLICT = {
  kind: "conflict" as const,
  reason: "the list changed after it was shown",
};

/**
 * Deletes the text for good. Only what the list shows now can be deleted, so
 * nothing goes when the permission was given again meanwhile.
 */
export async function deleteWithdrawnProductText(
  input: Deps & {
    home: TaxonomyHomeKey;
    source: ProductSource | null;
    items: Array<Pick<WithdrawnProductText, "kind" | "documentId" | "version">>;
    audits: AuditRepository;
    actor: string;
    now?: string;
  },
): Promise<DeleteWithdrawnProductTextResult> {
  const listed = await listWithdrawnProductText(input);
  const chosen = input.items.map((item) =>
    listed.find(
      ({ kind, documentId, version }) =>
        kind === item.kind && documentId === item.documentId && version === item.version,
    ),
  );
  // All are checked first, so a list that is out of date deletes nothing.
  if (chosen.some((item) => !item)) return CONFLICT;
  for (const item of new Set(chosen)) {
    const result =
      item!.kind === "copy"
        ? await deleteRegisteredDocument({
            ...input,
            documentId: item!.documentId,
            expectedUpdatedAt: item!.version,
          })
        : await deleteLabelDocumentText({ ...input, item: item! });
    if (result.kind === "not_found") return CONFLICT;
    if (result.kind !== "deleted") return result;
  }
  return { kind: "deleted" };
}

async function deleteLabelDocumentText(
  input: Deps & {
    home: TaxonomyHomeKey;
    item: WithdrawnProductText;
    audits: AuditRepository;
    actor: string;
    now?: string;
  },
): Promise<DeleteWithdrawnProductTextResult> {
  const now = input.now ?? new Date().toISOString();
  const document = await input.labelDocuments.getDocument(input.item.documentId);
  if (!document || String(document.version) !== input.item.version) return CONFLICT;
  const { documentId, home, labelKey, state, draft, published } = document;

  // Written first, so nothing disappears without a record.
  const recorded = await appendAuditRecord({
    repository: input.audits,
    tenantId: home.tenantId,
    // Audit rows need an inquiry id. A document has none, so its own id stands in.
    inquiryId: documentId,
    correlationId: documentId,
    category: "decision",
    action: "label_document.text_deleted",
    actor: input.actor,
    objectType: "LabelDocument",
    objectId: documentId,
    productIds: home.homeId === "_company" ? [] : [home.homeId],
    detail: {
      homeId: home.homeId,
      labelKey,
      state,
      urls: input.item.urls,
      received: input.item.received,
      textSha256: createHash("sha256")
        .update(JSON.stringify({ draft, published }))
        .digest("hex"),
    },
    now,
  });
  if (recorded.kind === "rejected") return recorded;

  const update = {
    draft: undefined,
    published: [],
    events: [
      ...document.events,
      { action: "text_deleted" as const, actor: input.actor, at: now },
    ],
  };
  const step = { documentId, fromVersion: document.version };
  const done =
    state === "published"
      ? // The version before it stays away too: it may hold the same text.
        await input.labelDocuments.switchPublished({
          retire: { ...step, update: { ...update, state: "withdrawn" } },
          removeNaturalKeys: await publishedNaturalKeys(document, input.generations),
          add: [],
          now,
        })
      : await input.labelDocuments.updateDocument({
          ...step,
          update: {
            ...update,
            // An empty one must not be published, or brought back by undo.
            state:
              state === "ready"
                ? "dismissed"
                : state === "superseded"
                  ? "withdrawn"
                  : state,
          },
          now,
        });
  return done ? { kind: "deleted" } : CONFLICT;
}
