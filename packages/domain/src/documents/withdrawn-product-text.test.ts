import assert from "node:assert/strict";
import test from "node:test";
import { InMemoryAuditRepository } from "../audit/in-memory-audit-repository.js";
import { InMemoryKnowledgeGenerationRepository } from "../knowledge/in-memory-knowledge-generation-repository.js";
import { InMemoryKnowledgeDocumentRepository } from "../retrieval/in-memory-document-repository.js";
import { indexKnowledgeDocument } from "../retrieval/index-knowledge-document.js";
import { searchDocumentsByLabels } from "../retrieval/search-documents-by-labels.js";
import { InMemoryLabelDocumentRepository } from "./in-memory-label-document-repository.js";
import {
  confirmLabelDocument,
  publishLabelDocument,
  undoLabelDocument,
} from "./label-document-flow.js";
import { checkSourceChanges } from "./check-source-changes.js";
import { deleteReceivedMaterial, saveReceivedMaterial } from "./received-materials.js";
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

test("changed files are found once a day, and a person can confirm the text", async () => {
  const { deps, draft, publish } = await setup();
  const one = await draft("docs/a.md");
  await publish(one.documentId);
  const two = await draft("docs/b.md", "area.other");
  await publish(two.documentId);
  const none = await draft(null, "area.third");
  await publish(none.documentId);

  let head = "abc";
  const trees: Record<string, Array<[string, string]>> = {
    abc: [["docs/a.md", "1"], ["docs/b.md", "1"]],
    def: [["docs/a.md", "2"], ["docs/b.md", "1"]],
    end: [["docs/a.md", "2"]],
  };
  const calls: string[] = [];
  const run = (now: string, allowed: typeof source | null = source) =>
    checkSourceChanges({
      ...deps,
      sourceOf: async () => allowed,
      now,
      reader: {
        latestCommit: async () => head,
        listFiles: async ({ commit }) => {
          calls.push(commit);
          if (!trees[commit]) throw new Error("github source http 500");
          return trees[commit]!.map(([path, sha]) => ({ path, sha, size: 1 }));
        },
      },
    });
  const changedOf = (documentId: string) =>
    deps.labelDocuments.records.get(documentId)!.sourceCheck?.changed;

  assert.deepEqual(await run("2026-12-29T00:00:00.000Z"), { checked: 3, changed: 0, failed: 0 });
  assert.deepEqual(calls, ["abc"]);
  head = "def";
  assert.equal((await run("2026-12-29T01:00:00.000Z")).checked, 0);
  assert.equal((await run("2026-12-30T01:00:00.000Z")).changed, 1);
  assert.deepEqual([changedOf(one.documentId), changedOf(two.documentId)], [["docs/a.md"], []]);
  assert.equal(
    deps.labelDocuments.records.get(none.documentId)!.sourceCheck?.unavailable,
    true,
  );

  // GitHub fails: what is known stays, and the answer is not "unchanged".
  head = "down";
  assert.equal((await run("2026-12-31T02:00:00.000Z")).failed, 2);
  assert.deepEqual(changedOf(one.documentId), ["docs/a.md"]);

  const seen = deps.labelDocuments.records.get(one.documentId)!;
  const confirm = (version: number) =>
    confirmLabelDocument({ ...deps, documentId: one.documentId, version });
  assert.equal((await confirm(seen.version - 1)).kind, "conflict");
  assert.equal((await confirm(seen.version)).kind, "done");
  assert.deepEqual(changedOf(one.documentId), []);

  // Compared with the confirmed version from now on; a deleted file is a change.
  head = "end";
  await run("2027-01-02T00:00:00.000Z");
  assert.deepEqual([changedOf(one.documentId), changedOf(two.documentId)], [[], ["docs/b.md"]]);
  const before = calls.length;
  await run("2027-01-04T00:00:00.000Z", null);
  assert.equal(calls.length, before);
});

test("text we were given is no evidence, and deleting it shows what quotes it", async () => {
  const { deps, draft, publish, search, list } = await setup();
  const save = (change: object = {}) =>
    saveReceivedMaterial({
      ...deps,
      title: "仕様メモ",
      body: "original memo",
      givenBy: "開発チーム",
      givenOn: "2026-12-28",
      ...change,
    });
  for (const bad of [
    { title: " " },
    { givenBy: "" },
    { givenOn: "2026-02-30" },
    { body: "a".repeat(24_001) },
    { home: { ...home, homeId: "_company" } },
  ]) {
    assert.equal((await save(bad)).kind, "rejected");
  }
  const saved = await save();
  assert.ok(saved.kind === "saved");
  const { materialId } = saved.material;
  assert.deepEqual(await search(source), []);

  const document = await draft(null);
  await deps.labelDocuments.updateDocument({
    documentId: document.documentId,
    fromVersion: document.version,
    update: { materials: [{ ref: "R1", kind: "received", title: "仕様メモ", materialId }] },
    now,
  });
  await publish(document.documentId);
  assert.deepEqual(await list(null), []);

  const remove = (key: typeof home) =>
    deleteReceivedMaterial({ ...deps, home: key, materialId });
  assert.equal((await remove({ ...home, homeId: "other" })).kind, "not_found");
  assert.equal((await remove(home)).kind, "deleted");
  const [record] = await deps.audits.listByInquiry({ inquiryId: materialId });
  assert.ok(!JSON.stringify(record).includes("original"));
  const items = await list(source);
  assert.deepEqual(items.map((item) => item.received), [["仕様メモ"]]);
  assert.equal(
    (await deleteWithdrawnProductText({ ...deps, source, items })).kind,
    "deleted",
  );
  assert.deepEqual(await search(source), []);
});
