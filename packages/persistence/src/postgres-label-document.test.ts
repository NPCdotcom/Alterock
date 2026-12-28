import assert from "node:assert/strict";
import test from "node:test";
import {
  createKnowledgeGenerationSuccessor,
  ensureKnowledgeGeneration,
  ensureTaxonomyCatalog,
  InMemoryIntakeRepository,
  InMemoryKnowledgeDocumentRepository,
  InMemoryKnowledgeGenerationRepository,
  InMemoryLabelDocumentRepository,
  InMemoryTaxonomyRepository,
  importInquiries,
  isLabelDocumentOutdated,
  listConfirmedAnswers,
  listHomeInquiries,
  publishLabelDocument,
  requestLabelDocument,
  runNextLabelDocument,
  searchDocumentsByLabels,
  undoLabelDocument,
  type LabelDocumentDeps,
  type LabelDocumentWriter,
} from "@alterock/domain";
import { newDb } from "pg-mem";
import { createKnowledgeDocumentRepository } from "./create-knowledge-document-repository.js";
import { createKnowledgeGenerationRepository } from "./create-knowledge-generation-repository.js";
import { createLabelDocumentRepository } from "./create-label-document-repository.js";

const home = { tenantId: "debug", homeId: "sikuttar" };
const labelKey = "area.auth";
let clock = Date.parse("2026-12-25T00:00:00.000Z");
const tick = () => new Date((clock += 1000)).toISOString();

async function memoryStores() {
  const documents = new InMemoryKnowledgeDocumentRepository();
  return {
    documents,
    generations: new InMemoryKnowledgeGenerationRepository(),
    labelDocuments: new InMemoryLabelDocumentRepository(documents),
  };
}

async function postgresStores() {
  const { Pool } = newDb({ autoCreateForeignKeyIndices: true }).adapters.createPg();
  const pool = new Pool();
  const documents = (await createKnowledgeDocumentRepository({ pool })).repository;
  return {
    documents,
    generations: (await createKnowledgeGenerationRepository({ pool })).repository,
    labelDocuments: await createLabelDocumentRepository({ pool, documents }),
  };
}

async function setUp(stores: Awaited<ReturnType<typeof memoryStores | typeof postgresStores>>) {
  const inquiries = new InMemoryIntakeRepository();
  const deps: LabelDocumentDeps = {
    ...stores,
    taxonomy: new InMemoryTaxonomyRepository(),
    inquiries,
  };
  await ensureTaxonomyCatalog({ home, repository: deps.taxonomy });
  const addAnswer = (answer: string) =>
    importInquiries({
      ...home,
      githubTarget: { provider: "github", repository: "o/r" },
      items: [{ externalId: "Q-1", title: "ログイン", body: "", answer }],
      actor: "user:a",
      repository: inquiries,
      answers: deps.labelDocuments,
      now: tick(),
    });
  await addAnswer("GitHub でログインします。");
  for (const inquiry of inquiries.inquiries.values()) {
    inquiry.labels = [{ labelKey, confidence: 0.9 } as never];
  }
  const writer = (headings: string[], quote: string): LabelDocumentWriter => ({
    model: "m",
    promptVersion: "p@1",
    selectFiles: async () => [],
    write: async () => ({
      title: "認証",
      sections: headings.map((heading) => ({
        heading,
        statements: [{ text: `${heading}の説明`, citations: [{ ref: "A1", quote }] }],
        questionRefs: ["Q1"],
      })),
    }),
  });
  const draft = async (headings: string[], quote = "GitHub でログイン") => {
    const requested = await requestLabelDocument({
      ...deps,
      home,
      labelKey,
      include: [],
      source: null,
      excludedInquiryIds: [],
      actor: "user:a",
      now: tick(),
    });
    assert.equal(requested.kind, "done");
    const result = await runNextLabelDocument({
      ...deps,
      writer: writer(headings, quote),
      reader: {
        latestCommit: () => assert.fail("no files were requested"),
        listFiles: async () => [],
        readFile: async () => ({ text: "", url: "" }),
      },
      sourceOf: async () => null,
      clock: tick,
    });
    assert.ok(result.kind === "ready", JSON.stringify(result));
    return result.document;
  };
  const publish = (documentId: string, sections: Array<[string, string, string?]>, replaces?: { documentId: string; keepSectionIds: string[] }) =>
    publishLabelDocument({
      ...deps,
      documentId,
      replaces,
      sections: sections.map(([sectionId, heading, body]) => ({
        sectionId,
        heading,
        body: body ?? `${heading}の説明`,
      })),
      actor: "user:b",
      now: tick(),
    });
  const found = async (generationId?: string) => {
    const result = await searchDocumentsByLabels({
      ...home,
      generationId,
      labelKeys: [labelKey],
      repository: deps.documents,
      generationRepository: deps.generations,
    });
    assert.ok("hits" in result);
    return result.hits.map((hit) => hit.document.title).sort();
  };
  return { deps, addAnswer, draft, publish, found };
}

for (const [name, stores] of [
  ["memory", memoryStores],
  ["postgres", postgresStores],
] as const) {
  test(`${name}: publish selected headings, replace them, and undo step by step`, async () => {
    const { deps, draft, publish, found } = await setUp(await stores());
    const undo = (documentId: string) =>
      undoLabelDocument({ ...deps, documentId, actor: "user:b", now: tick() });

    const first = await draft(["A", "B"]);
    assert.deepEqual(await found(), []);
    assert.equal((await publish(first.documentId, [["s1", "A"]])).kind, "done");
    assert.deepEqual(await found(), ["A"]);
    assert.equal((await publish(first.documentId, [["s2", "B"]])).kind, "conflict");

    // An index being prepared must not lose or keep other text after switching.
    const next = await createKnowledgeGenerationSuccessor({
      home,
      repository: deps.generations,
    });
    assert.ok(next.kind === "created");
    const second = await draft(["C", "D"]);
    assert.deepEqual(await found(), ["A"]);
    const both: Array<[string, string]> = [["s1", "C"], ["s2", "D"]];
    const replacing = (...keepSectionIds: string[]) => ({
      documentId: first.documentId,
      keepSectionIds,
    });
    assert.equal((await publish(second.documentId, both)).kind, "conflict");
    assert.equal((await publish(second.documentId, both, replacing("s9"))).kind, "rejected");
    assert.equal((await publish(second.documentId, both, replacing())).kind, "done");
    assert.deepEqual(await found(), ["C", "D"]);
    assert.deepEqual(await found(next.generation.generationId), ["C", "D"]);

    assert.equal((await undo(first.documentId)).kind, "conflict");
    assert.equal((await undo(second.documentId)).kind, "done");
    assert.deepEqual(await found(), ["A"]);
    assert.deepEqual(await found(next.generation.generationId), ["A"]);
    assert.equal((await undo(first.documentId)).kind, "done");
    assert.deepEqual(await found(), []);

    const states = (await deps.labelDocuments.listDocuments(home)).map((item) => item.state);
    assert.deepEqual(states, ["withdrawn", "withdrawn"]);
    const events = (await deps.labelDocuments.getDocument(first.documentId))?.events;
    assert.deepEqual(events?.map((item) => item.action), [
      "requested",
      "published",
      "superseded",
      "restored",
      "withdrawn",
    ]);
  });

  test(`${name}: a heading with a false quote needs a correction first`, async () => {
    const { draft, publish, found } = await setUp(await stores());
    const { documentId } = await draft(["A"], "この引用は存在しません");
    assert.equal((await publish(documentId, [["s1", "A"]])).kind, "rejected");
    assert.equal((await publish(documentId, [["s9", "A"]])).kind, "rejected");
    assert.equal((await publish(documentId, [["s1", "A", "あ".repeat(1001)]])).kind, "rejected");
    const fixed = await publish(documentId, [["s1", "A", "人が直した説明"]]);
    assert.ok(fixed.kind === "done");
    assert.equal(fixed.document.published[0]?.edited, true);
    assert.deepEqual(await found(), ["A"]);
  });

  test(`${name}: a corrected heading can be kept across versions`, async () => {
    const { deps, draft, publish, found } = await setUp(await stores());
    const first = await draft(["A"]);
    await publish(first.documentId, [["s1", "A", "人が直した説明"]]);
    const second = await draft(["C"]);
    const result = await publish(second.documentId, [["s1", "C"]], {
      documentId: first.documentId,
      keepSectionIds: ["s1"],
    });
    assert.ok(result.kind === "done");
    assert.deepEqual(result.document.published.map(({ sectionId, edited }) => [sectionId, edited]), [
      ["s1", false],
      ["k1", true],
    ]);
    assert.deepEqual(await found(), ["A", "C"]);
    await undoLabelDocument({
      ...deps,
      documentId: second.documentId,
      actor: "user:b",
      now: tick(),
    });
    assert.deepEqual(await found(), ["A"]);
  });

  test(`${name}: two people publishing at once leave one result`, async () => {
    const { deps, draft, publish, found } = await setUp(await stores());
    await ensureKnowledgeGeneration({ home, repository: deps.generations });
    const { documentId } = await draft(["A", "B"]);
    const results = await Promise.all([
      publish(documentId, [["s1", "A"]]),
      publish(documentId, [["s2", "B"]]),
    ]);
    assert.deepEqual(results.map((item) => item.kind).sort(), ["conflict", "done"]);
    assert.equal((await found()).length, 1);
  });

  test(`${name}: one open draft per label, a changed answer makes it outdated`, async () => {
    const { deps, addAnswer, draft } = await setUp(await stores());
    const document = await draft(["A"]);
    const again = await requestLabelDocument({
      ...deps,
      home,
      labelKey,
      include: [],
      source: null,
      excludedInquiryIds: [],
      actor: "user:a",
    });
    assert.ok(again.kind === "done");
    assert.equal(again.document.documentId, document.documentId);

    const outdated = async () =>
      isLabelDocumentOutdated(
        document,
        await listHomeInquiries(home, deps.inquiries),
        await listConfirmedAnswers(home, deps),
      );
    assert.equal(await outdated(), false);
    await addAnswer("メールでログインします。");
    assert.equal(await outdated(), true);
  });
}

test("reference answers are saved together, and a later save replaces them", async () => {
  const { labelDocuments } = await postgresStores();
  const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  const save = (answers: Array<{ inquiryId: string; answer: string }>) =>
    labelDocuments.saveReferenceAnswers({ home, answers, actor: "user:a", now: tick() });
  await save([]);
  await save([
    { inquiryId: id(1), answer: "a" },
    { inquiryId: id(2), answer: "b" },
  ]);
  await save([
    { inquiryId: id(2), answer: "c" },
    { inquiryId: id(3), answer: "d" },
    { inquiryId: id(3), answer: "e" },
  ]);
  const saved = await labelDocuments.listReferenceAnswers(home);
  assert.deepEqual(saved.map((row) => [row.inquiryId, row.answer]).sort(), [
    [id(1), "a"],
    [id(2), "c"],
    [id(3), "e"],
  ]);
});

for (const [name, open] of [
  ["memory", memoryStores],
  ["postgres", postgresStores],
] as const) {
  test(`${name}: received materials and the day of the last comparison are kept`, async () => {
    const stores = await open();
    const { labelDocuments } = stores;
    const { draft, publish } = await setUp(stores);
    const save = (title: string, homeId = home.homeId) =>
      labelDocuments.saveReceivedMaterial({
        home: { ...home, homeId },
        title,
        body: "text",
        givenBy: "team",
        givenOn: "2026-12-28",
        savedBy: "user:a",
        savedAt: tick(),
      });
    const first = await save("a");
    await save("b");
    await save("c", "other");
    const titles = async () =>
      (await labelDocuments.listReceivedMaterials(home)).map((item) => item.title);
    assert.deepEqual(await titles(), ["b", "a"]);
    assert.deepEqual((await labelDocuments.listReceivedMaterials(home))[1], first);
    await labelDocuments.deleteReceivedMaterial(first.materialId);
    assert.deepEqual(await titles(), ["b"]);

    const before = "2026-12-28T00:00:00.000Z";
    const document = await draft(["h"]);
    assert.equal(await labelDocuments.findDocumentToCheck(before), null);
    await publish(document.documentId, [["s1", "h"]]);
    const due = await labelDocuments.findDocumentToCheck(before);
    assert.equal(due?.documentId, document.documentId);
    await labelDocuments.updateDocument({
      documentId: due!.documentId,
      fromVersion: due!.version,
      update: { sourceCheck: { at: before, changed: ["a.ts"] } },
      now: tick(),
    });
    assert.equal(await labelDocuments.findDocumentToCheck(before), null);
    const later = await labelDocuments.findDocumentToCheck("2026-12-29T00:00:00.000Z");
    assert.deepEqual(later?.sourceCheck?.changed, ["a.ts"]);
  });
}
