import {
  mayUseProductFile,
  productFileOf,
  type ProductSource,
} from "../catalog/product-source-access.js";
import type { TaxonomyHomeKey } from "../taxonomy/types.js";
import type {
  LabelDocumentRecord,
  LabelDocumentRepository,
  SourceCheck,
} from "./store-types.js";
import type { ProductSourceReader } from "./types.js";
import { sourcesOf } from "./withdrawn-product-text.js";

const CHECK_EVERY_MS = 24 * 60 * 60_000;
const MAX_HOMES = 20;

/**
 * Tells which files changed since each published document was written, once a
 * day. Nothing is rewritten: a person decides whether to make a new draft.
 */
export async function checkSourceChanges(input: {
  labelDocuments: LabelDocumentRepository;
  reader: Pick<ProductSourceReader, "latestCommit" | "listFiles">;
  sourceOf: (home: TaxonomyHomeKey) => Promise<ProductSource | null>;
  now?: string;
}): Promise<{ checked: number; changed: number; failed: number }> {
  const now = input.now ?? new Date().toISOString();
  const before = new Date(Date.parse(now) - CHECK_EVERY_MS).toISOString();
  const totals = { checked: 0, changed: 0, failed: 0 };

  for (let round = 0; round < MAX_HOMES; round += 1) {
    const next = await input.labelDocuments.findDocumentToCheck(before);
    if (!next) break;
    const all = await input.labelDocuments.listDocuments(next.home);
    const due = all.filter(
      (item) => item.state === "published" && (item.sourceCheck?.at ?? "") < before,
    );
    const source = await input.sourceOf(next.home);
    // Several documents were often written from the same commit.
    const lists = new Map<string, Promise<Map<string, string | undefined>>>();
    const filesAt = (repository: string, commit: string) => {
      const known = lists.get(commit);
      if (known) return known;
      const list = input.reader
        .listFiles({ repository, commit })
        .then((files) => new Map(files.map(({ path, sha }) => [path, sha])));
      lists.set(commit, list);
      return list;
    };
    let latest: Promise<string> | undefined;

    const check = async (document: LabelDocumentRecord): Promise<SourceCheck> => {
      const sources = sourcesOf(document, all).filter(({ kind }) => kind === "file");
      if (
        !source ||
        sources.length === 0 ||
        sources.some(({ url }) => !mayUseProductFile(url, source))
      ) {
        return { at: now, changed: [], unavailable: true };
      }
      try {
        latest ??= input.reader.latestCommit(source.repository);
        const commit = await latest;
        const current = await filesAt(source.repository, commit);
        const changed = new Set<string>();
        for (const { url } of sources) {
          const { path, ref } = productFileOf(url!)!;
          const written = await filesAt(
            source.repository,
            document.confirmedCommit ?? ref,
          );
          if (!current.has(path) || current.get(path) !== written.get(path)) {
            changed.add(path);
          }
        }
        return { at: now, commit, changed: [...changed] };
      } catch (error) {
        // What was known before stays, and the next try is tomorrow.
        return {
          changed: [],
          ...document.sourceCheck,
          at: now,
          error: error instanceof Error ? error.message : "unknown error",
        };
      }
    };

    for (const document of due) {
      const sourceCheck = await check(document);
      await input.labelDocuments.updateDocument({
        documentId: document.documentId,
        fromVersion: document.version,
        update: { sourceCheck },
        now,
      });
      totals.checked += 1;
      if (sourceCheck.changed.length > 0) totals.changed += 1;
      if (sourceCheck.error) totals.failed += 1;
    }
  }
  return totals;
}
