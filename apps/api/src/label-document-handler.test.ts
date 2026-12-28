import assert from "node:assert/strict";
import test from "node:test";
import {
  ensureTenantProductCatalog,
  importInquiries,
  InMemoryAuditRepository,
  InMemoryIntakeRepository,
  InMemoryKnowledgeDocumentRepository,
  InMemoryKnowledgeGenerationRepository,
  InMemoryLabelDocumentRepository,
  InMemoryTaxonomyRepository,
  InMemoryTenantProductCatalogRepository,
  productSourceOf,
  runNextLabelDocument,
} from "@alterock/domain";
import {
  handleConfirmLabelDocument,
  handleDeleteReceivedMaterial,
  handleSaveReceivedMaterial,
  handleDismissLabelDocument,
  handleGetLabelDocuments,
  handlePublishLabelDocument,
  handleRequestLabelDocument,
  handleUndoLabelDocument,
} from "./label-document-handler.js";
import {
  handleDeleteWithdrawnText,
  handleGetSourceAccess,
  handleSetSourceAccess,
} from "./source-access-handler.js";

const home = { tenantId: "debug", homeId: "sikuttar" };

async function makeDeps() {
  const catalog = new InMemoryTenantProductCatalogRepository();
  await ensureTenantProductCatalog({ repository: catalog });
  const documents = new InMemoryKnowledgeDocumentRepository();
  const deps = {
    taxonomy: new InMemoryTaxonomyRepository(),
    inquiries: new InMemoryIntakeRepository(),
    documents,
    generations: new InMemoryKnowledgeGenerationRepository(),
    labelDocuments: new InMemoryLabelDocumentRepository(documents),
    catalog,
    defaultTenantId: "debug",
  };
  await importInquiries({
    ...home,
    githubTarget: { provider: "github", repository: "o/r" },
    items: ["1", "2"].map((id) => ({ externalId: id, title: `title ${id}`, body: "" })),
    actor: "user:a",
    repository: deps.inquiries,
    answers: deps.labelDocuments,
  });
  for (const inquiry of deps.inquiries.inquiries.values()) {
    inquiry.labels = [{ labelKey: "area.auth", confidence: 0.9 } as never];
  }
  return deps;
}

const allow = async (deps: Awaited<ReturnType<typeof makeDeps>>, paths: string[]) => {
  const result = await handleSetSourceAccess(
    { ...home, allowed: paths.length > 0, repository: "o/r", paths, permission: "開発チーム" },
    "user:b",
    deps,
  );
  assert.equal(result.status, 200);
};

test("request, review, publish and undo through the API", async () => {
  const deps = await makeDeps();
  await allow(deps, ["src/"]);
  const view = async () => {
    const result = await handleGetLabelDocuments(home, deps);
    assert.ok(result.status === 200);
    return result.body;
  };
  const auth = async () => (await view()).labels.find((item) => item.labelKey === "area.auth")!;
  assert.ok((await view()).labels.every((item) => item.labelKey !== "topic.general"));

  const [excluded] = (await auth()).questions;
  const request = {
    ...home,
    labelKey: "area.auth",
    include: ["src/"],
    excludedInquiryIds: [excluded!.inquiryId],
  };
  for (const bad of [
    { ...request, include: ["../secret"] },
    { ...request, include: ["/etc"] },
    { ...request, include: ["src/", "docs/"] },
    { ...request, labelKey: "topic.general" },
    { ...request, labelKey: "none" },
    null,
  ]) {
    assert.equal((await handleRequestLabelDocument(bad, "user:a", deps)).status, 400);
  }
  assert.equal((await handleRequestLabelDocument(request, "user:a", deps)).status, 202);
  assert.equal((await auth()).draft?.state, "queued");

  const seen: string[] = [];
  await runNextLabelDocument({
    ...deps,
    sourceOf: (key) => productSourceOf(deps.catalog, key),
    reader: {
      latestCommit: async () => "abc",
      listFiles: async () => [{ path: "src/a.ts", size: 1 }],
      readFile: async () => ({ text: "login with GitHub", url: "https://github.com/o/r/blob/abc/src/a.ts" }),
    },
    writer: {
      model: "m",
      promptVersion: "p",
      selectFiles: async () => ["src/a.ts"],
      write: async ({ questions }) => {
        seen.push(...questions.map((item) => item.inquiryId));
        return {
          sections: [
            {
              heading: "ログイン",
              statements: [
                { text: "GitHub を使う", citations: [{ ref: "F1", quote: "login with GitHub" }] },
              ],
              questionRefs: ["Q1"],
            },
          ],
        };
      },
    },
  });
  assert.equal(seen.length, 1);
  assert.ok(!seen.includes(excluded!.inquiryId));

  const { draft } = await auth();
  assert.equal(draft?.commit, "abc");
  assert.equal(draft?.sections[0]?.citations[0]?.url, "https://github.com/o/r/blob/abc/src/a.ts");
  const id = draft!.documentId;
  const sections = [{ sectionId: "s1", heading: "ログイン", body: "GitHub を使う" }];
  assert.equal((await handlePublishLabelDocument(id, { sections: [] }, "u", deps)).status, 400);
  assert.equal((await handlePublishLabelDocument("none", { sections }, "u", deps)).status, 404);
  assert.equal((await handlePublishLabelDocument(id, { sections }, "user:b", deps)).status, 200);
  assert.equal((await handlePublishLabelDocument(id, { sections }, "user:b", deps)).status, 409);
  assert.equal((await handleDismissLabelDocument(id, "user:b", deps)).status, 409);

  const { published, draft: none } = await auth();
  assert.equal(none, null);
  assert.equal(published?.publishedBy, "user:b");
  assert.equal(published?.outdated, false);
  assert.equal((await handleUndoLabelDocument(id, "user:b", deps)).status, 200);
  assert.equal((await auth()).published, null);
});

test("files are read only while the product allows it", async () => {
  const deps = await makeDeps();
  const request = { ...home, labelKey: "area.auth", include: ["src/"], excludedInquiryIds: [] };
  const ask = () => handleRequestLabelDocument(request, "user:a", deps);

  // The product has a repository for issues. That alone allows nothing.
  const before = await handleGetSourceAccess(home, deps);
  assert.ok(before.status === 200 && before.body.issueRepository && !before.body.access);
  assert.equal((await ask()).status, 400);
  const view = await handleGetLabelDocuments(home, deps);
  assert.ok(view.status === 200);
  assert.deepEqual([view.body.repository, view.body.include], [undefined, []]);

  await allow(deps, ["src/"]);
  assert.equal((await ask()).status, 202);
  await allow(deps, []);
  const never = () => assert.fail("a file was asked for");
  const result = await runNextLabelDocument({
    ...deps,
    sourceOf: (key) => productSourceOf(deps.catalog, key),
    reader: { latestCommit: never, listFiles: never, readFile: never },
    writer: { model: "m", promptVersion: "p", selectFiles: never, write: never },
  });
  assert.ok(result.kind === "failed" && result.document.error?.includes("not allowed"));

  const after = await handleGetSourceAccess(home, deps);
  assert.ok(after.status === 200 && after.body.access);
  assert.deepEqual([after.body.access.allowed, after.body.access.setBy], [false, "user:b"]);
  assert.equal((await handleGetSourceAccess({ ...home, homeId: "_company" }, deps)).status, 404);
  assert.equal((await handleSetSourceAccess({ ...home, allowed: true }, "u", deps)).status, 400);
});

test("after the permission ends, a draft is not published and its text can be deleted", async () => {
  const deps = await makeDeps();
  const audits = new InMemoryAuditRepository();
  await allow(deps, ["src/"]);
  const { document } = await deps.labelDocuments.createDocument({
    home,
    labelKey: "area.auth",
    include: ["src/"],
    excludedInquiryIds: [],
    createdBy: "user:a",
    now: "2026-12-28T00:00:00.000Z",
  });
  const reader = {
    latestCommit: async () => "abc",
    listFiles: async () => [{ path: "src/a.ts", size: 1 }],
    readFile: async () => ({
      text: "login with GitHub",
      url: "https://github.com/o/r/blob/abc/src/a.ts",
    }),
  };
  const writer = {
    model: "m",
    promptVersion: "p",
    selectFiles: async () => ["src/a.ts"],
    write: async () => ({
      sections: [
        {
          heading: "h",
          statements: [{ text: "x", citations: [{ ref: "F1", quote: "login with GitHub" }] }],
          questionRefs: ["Q1"],
        },
      ],
    }),
  };
  const sourceOf = (key: typeof home) => productSourceOf(deps.catalog, key);
  assert.equal((await runNextLabelDocument({ ...deps, sourceOf, reader, writer })).kind, "ready");
  const withdrawn = async () => {
    const result = await handleGetSourceAccess(home, deps);
    assert.ok(result.status === 200);
    return result.body.withdrawn;
  };
  assert.deepEqual(await withdrawn(), []);

  await allow(deps, []);
  const [item] = await withdrawn();
  assert.deepEqual([item?.title, item?.state], ["認証", "ready"]);
  const sections = [{ sectionId: "s1", heading: "h", body: "x" }];
  const refused = await handlePublishLabelDocument(document.documentId, { sections }, "u", deps);
  assert.equal(refused.status, 400);

  const remove = (items: unknown[]) =>
    handleDeleteWithdrawnText({ ...home, items }, "user:b", { ...deps, audits });
  assert.equal((await remove([])).status, 400);
  assert.equal((await remove([{ ...item, version: "0" }])).status, 409);
  assert.equal((await remove([item])).status, 200);
  assert.deepEqual(await withdrawn(), []);
  assert.equal((await audits.listByInquiry({ inquiryId: document.documentId })).length, 1);
});

test("a draft is dropped when the permission ends while it is written", async () => {
  const deps = await makeDeps();
  await allow(deps, ["src/"]);
  await handleRequestLabelDocument(
    { ...home, labelKey: "area.auth", include: ["src/"], excludedInquiryIds: [] },
    "user:a",
    deps,
  );
  const result = await runNextLabelDocument({
    ...deps,
    sourceOf: (key) => productSourceOf(deps.catalog, key),
    reader: {
      latestCommit: async () => "abc",
      listFiles: async () => [{ path: "src/a.ts", size: 1 }],
      readFile: async () => ({ text: "login with GitHub", url: "u" }),
    },
    writer: {
      model: "m",
      promptVersion: "p",
      selectFiles: async () => ["src/a.ts"],
      write: async () => {
        await allow(deps, []);
        return { sections: [] };
      },
    },
  });
  assert.ok(result.kind === "failed" && result.document.draft === undefined);
});

test("a product without readable files gets a document from text we were given", async () => {
  const deps = await makeDeps();
  const audits = new InMemoryAuditRepository();
  const material = {
    ...home,
    title: "メモ",
    body: "Sessions end after thirty days.",
    givenBy: "開発チーム",
    givenOn: "2026-12-28",
  };
  assert.equal((await handleSaveReceivedMaterial({ ...material, body: " " }, "u", deps)).status, 400);
  const saved = await handleSaveReceivedMaterial(material, "user:b", deps);
  assert.ok(saved.status === 200);
  const { materialId } = saved.body.received[0]!;

  const request = { ...home, labelKey: "area.auth", include: [], receivedIds: [materialId] };
  assert.equal(
    (await handleRequestLabelDocument({ ...request, receivedIds: ["x"] }, "u", deps)).status,
    409,
  );
  assert.equal((await handleRequestLabelDocument(request, "user:a", deps)).status, 202);
  const never = () => assert.fail("a file was asked for");
  const result = await runNextLabelDocument({
    ...deps,
    sourceOf: (key) => productSourceOf(deps.catalog, key),
    reader: { latestCommit: never, listFiles: never, readFile: never },
    writer: {
      model: "m",
      promptVersion: "p",
      selectFiles: never,
      write: async ({ materials }) => {
        assert.deepEqual(materials.map((item) => [item.ref, item.text]), [["R1", material.body]]);
        return {
          sections: [
            {
              heading: "期限",
              statements: [
                { text: "30日で切れます", citations: [{ ref: "R1", quote: "end after thirty days" }] },
              ],
              questionRefs: ["Q1", "Q2"],
            },
          ],
        };
      },
    },
  });
  assert.ok(result.kind === "ready");
  const id = result.document.documentId;
  const sections = [{ sectionId: "s1", heading: "期限", body: "30日で切れます" }];
  const published = await handlePublishLabelDocument(id, { sections }, "user:b", deps);
  assert.ok(published.status === 200);
  const view = published.body.labels.find((item) => item.labelKey === "area.auth")!.published!;
  assert.equal(view.sourceCheck, null);
  const confirmed = await handleConfirmLabelDocument(id, { version: view.version }, "user:c", deps);
  assert.ok(confirmed.status === 200);
  const after = confirmed.body.labels.find((item) => item.labelKey === "area.auth")!.published!;
  // Confirming does not change who published it.
  assert.equal(after.publishedBy, "user:b");
  assert.equal((await handleConfirmLabelDocument(id, { version: view.version }, "u", deps)).status, 409);

  // Asked for with a material that is deleted before the draft is written.
  assert.equal((await handleRequestLabelDocument(request, "user:a", deps)).status, 202);
  const remove = () =>
    handleDeleteReceivedMaterial(materialId, home, "user:b", { ...deps, audits });
  assert.equal((await remove()).status, 200);
  assert.equal((await remove()).status, 404);
  const late = await runNextLabelDocument({
    ...deps,
    sourceOf: async () => null,
    reader: { latestCommit: never, listFiles: never, readFile: never },
    writer: { model: "m", promptVersion: "p", selectFiles: never, write: never },
  });
  assert.ok(late.kind === "failed" && late.document.error?.includes("deleted"));
});
