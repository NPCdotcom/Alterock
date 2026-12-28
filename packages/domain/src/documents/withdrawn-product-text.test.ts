import assert from "node:assert/strict";
import test from "node:test";
import { InMemoryAuditRepository } from "../audit/in-memory-audit-repository.js";
import { InMemoryKnowledgeGenerationRepository } from "../knowledge/in-memory-knowledge-generation-repository.js";
import { InMemoryKnowledgeDocumentRepository } from "../retrieval/in-memory-document-repository.js";
import { indexKnowledgeDocument } from "../retrieval/index-knowledge-document.js";
import { searchDocumentsByLabels } from "../retrieval/search-documents-by-labels.js";
import { InMemoryLabelDocumentRepository } from "./in-memory-label-document-repository.js";
import { publishLabelDocument, undoLabelDocument } from "./label-document-flow.js";
import {
  deleteWithdrawnProductText,
  listWithdrawnProductText,
} from "./withdrawn-product-text.js";

const home = { tenantId: "debug", homeId: "sikuttar" };
const now = "2026-12-28T00:00:00.000Z";
const fileUrl = (path: string) => `https://github.com/o/r/blob/abc/${path}`;
const source = { repository: "O/R", paths: ["docs/"] };

async function setup() {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const deps = {
    home,
    documents,
    generations: new InMemoryKnowledgeGenerationRepository(),
    labelDocuments: new InMemoryLabelDocumentRepository(documents),
    audits: new InMemoryAuditRepository(),
    actor: "user:b",
  };
  const add = (type: "github" | "manual", path: string) =>
    indexKnowledgeDocument({
      ...home,
      title: path,
      body: `original ${path}`,
      labelKeys: ["area.auth"],
      source: { type, externalId: fileUrl(path), url: fileUrl(path) },
      repository: documents,
      generationRepository: deps.generations,
      now,
    });
  let minute = 0;
  const draft = async (path: string | null, labelKey = "area.auth") => {
    minute += 1;
    const { document } = await deps.labelDocuments.createDocument({
      home,
      labelKey,
      include: [],
      excludedInquiryIds: [],
      createdBy: "user:a",
      now: `2026-12-28T00:${String(minute).padStart(2, "0")}:00.000Z`,
    });
    return (await deps.labelDocuments.updateDocument({
      documentId: document.documentId,
      fromVersion: document.version,
      update: {
        state: "ready",
        draft: {
          labelKey,
          title: "t",
          sections: [
            {
              heading: "h",
              statements: [
                { text: "says", citations: [{ ref: "F1", quote: "original quote" }] },
              ],
              questionRefs: [],
              conflicts: [],
              problems: [],
            },
          ],
          unanswered: [],
        },
        materials: path ? [{ ref: "F1", kind: "file", title: path, url: fileUrl(path) }] : [],
      },
      now,
    }))!;
  };
  const publish = async (documentId: string, replaces?: { documentId: string; keepSectionIds: string[] }) => {
    const result = await publishLabelDocument({
      ...deps,
      documentId,
      sections: [{ sectionId: "s1", heading: "h", body: "original body" }],
      replaces,
    });
    assert.equal(result.kind, "done");
  };
  const search = async (allowed: typeof source | null | undefined) => {
    const result = await searchDocumentsByLabels({
      ...home,
      labelKeys: ["area.auth"],
      repository: documents,
      generationRepository: deps.generations,
      sourceOf: allowed === undefined ? undefined : async () => allowed,
    });
    assert.ok("hits" in result);
    return result.hits.map((hit) => hit.document.title).sort();
  };
  const list = (allowed: typeof source | null) =>
    listWithdrawnProductText({ ...deps, source: allowed });
  return { deps, add, draft, publish, search, list };
}

test("a copy is evidence only while its file may be read", async () => {
  const { add, search, list } = await setup();
  await add("github", "docs/a.md");
  await add("github", "src/b.ts");
  await add("manual", "note");

  assert.deepEqual(await search(source), ["docs/a.md", "note"]);
  assert.deepEqual(await search({ ...source, repository: "o/other" }), ["note"]);
  assert.deepEqual(await search(null), ["note"]);
  // A caller that forgets to ask finds less, not more.
  assert.deepEqual(await search(undefined), ["note"]);

  assert.deepEqual((await list(source)).map((item) => item.title), ["src/b.ts"]);
  assert.equal((await list(null)).length, 2);
});

test("deleting removes the text everywhere and records only where it came from", async () => {
  const { deps, add, draft, publish, search, list } = await setup();
  await add("github", "docs/a.md");
  const old = await draft("docs/a.md");
  await publish(old.documentId);
  const current = await draft("docs/b.md");
  await publish(current.documentId, { documentId: old.documentId, keepSectionIds: [] });
  const waiting = await draft("docs/c.md");
  const own = await draft(null, "area.other");

  const items = await list(null);
  assert.deepEqual(
    items.map((item) => item.state).sort(),
    ["published", "ready", "superseded", undefined],
  );
  assert.ok(items.every((item) => item.documentId !== own.documentId));
  assert.deepEqual(await search(null), ["h"]);

  const result = await deleteWithdrawnProductText({ ...deps, source: null, items });
  assert.equal(result.kind, "deleted");
  assert.deepEqual(await list(null), []);
  assert.deepEqual(await search(source), []);

  const kept = JSON.stringify([
    [...deps.labelDocuments.records.values()].filter(
      (item) => item.documentId !== own.documentId,
    ),
    [...deps.documents.documents.values()],
  ]);
  assert.ok(!kept.includes("original"));
  const states = [old, current, waiting].map(
    (item) => deps.labelDocuments.records.get(item.documentId)!.state,
  );
  assert.deepEqual(states, ["withdrawn", "withdrawn", "dismissed"]);
  for (const item of items) {
    const [record] = await deps.audits.listByInquiry({ inquiryId: item.documentId });
    assert.equal(record?.actor, "user:b");
    const detail = JSON.stringify(record?.detail);
    assert.ok(!detail.includes("original") && detail.includes(item.urls[0]!));
  }
});

test("headings kept from an earlier version still count as text of its files", async () => {
  const { draft, publish, list } = await setup();
  const old = await draft("docs/a.md");
  await publish(old.documentId);
  const next = await draft(null);
  await publish(next.documentId, { documentId: old.documentId, keepSectionIds: ["s1"] });
  const listed = await list(null);
  assert.ok(listed.some((item) => item.documentId === next.documentId));
});

test("nothing is deleted when the list is out of date or the permission is back", async () => {
  const { deps, add, draft, publish, list } = await setup();
  await add("github", "docs/a.md");
  const document = await draft("docs/b.md");
  await publish(document.documentId);
  const items = await list(null);

  const back = await deleteWithdrawnProductText({ ...deps, source, items });
  assert.equal(back.kind, "conflict");
  await undoLabelDocument({ ...deps, documentId: document.documentId });
  const stale = await deleteWithdrawnProductText({ ...deps, source: null, items });
  assert.equal(stale.kind, "conflict");
  assert.equal((await list(null)).length, 2);
});
