import assert from "node:assert/strict";
import test from "node:test";
import {
  ensureTenantProductCatalog,
  importInquiries,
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
  handleDismissLabelDocument,
  handleGetLabelDocuments,
  handlePublishLabelDocument,
  handleRequestLabelDocument,
  handleUndoLabelDocument,
} from "./label-document-handler.js";
import { handleGetSourceAccess, handleSetSourceAccess } from "./source-access-handler.js";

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
      readFile: async () => ({ text: "login with GitHub", url: "https://example.test/a" }),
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
  assert.equal(draft?.sections[0]?.citations[0]?.url, "https://example.test/a");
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
