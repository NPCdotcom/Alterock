import assert from "node:assert/strict";
import test from "node:test";
import { InMemoryKnowledgeGenerationRepository } from "../knowledge/in-memory-knowledge-generation-repository.js";
import { InMemoryKnowledgeDocumentRepository } from "./in-memory-document-repository.js";
import { indexKnowledgeDocument } from "./index-knowledge-document.js";
import { findProductTools, OFFICIAL_TOOLS } from "./official-tools.js";
import { searchDocumentsByLabels } from "./search-documents-by-labels.js";

test("every tool has its own id and secure pages", () => {
  assert.equal(
    new Set(OFFICIAL_TOOLS.map((tool) => tool.toolId)).size,
    OFFICIAL_TOOLS.length,
  );
  for (const { pages } of OFFICIAL_TOOLS) {
    assert.ok(pages.length > 0 && pages.every((page) => page.url.startsWith("https://")));
  }
});

test("tools are found only in files that may be read", async () => {
  const files: Record<string, string> = {
    "package.json": '{"dependencies":{"hono":"^4"},"devDependencies":{"wrangler":"4"}}',
    "apps/web/package.json": '{"dependencies":{"react":"19"}}',
    "broken/package.json": "{",
    ".github/workflows/ci.yml": "",
    "secret/package.json": '{"dependencies":{"zod":"3"}}',
  };
  const read: string[] = [];
  const reader = {
    latestCommit: async () => "c",
    listFiles: async () =>
      Object.keys(files).map((path) => ({ path, size: 1 })),
    readFile: async ({ path }: { path: string }) => {
      read.push(path);
      return { text: files[path]!, url: "" };
    },
  };
  const source = {
    repository: "o/r",
    paths: ["package.json", "apps/", "broken/", ".github/"],
  };
  const result = await findProductTools(source, reader);
  assert.ok(result.kind === "read");
  assert.deepEqual([...result.foundIn].sort(), [
    ["cloudflare-workers", "package.json"],
    ["github-actions", ".github/workflows/ci.yml"],
    ["hono", "package.json"],
    ["react", "apps/web/package.json"],
  ]);
  assert.ok(!read.includes("secret/package.json"));

  read.length = 0;
  assert.equal((await findProductTools(null, reader)).kind, "not_allowed");
  assert.deepEqual(read, []);
  const down = { ...reader, latestCommit: async () => Promise.reject(new Error()) };
  assert.equal((await findProductTools(source, down)).kind, "unreadable");
});

test("a product may use the company's official pages, and nothing else of others", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const add = (
    tenantId: string,
    homeId: string,
    title: string,
    type: "web" | "manual",
    url?: string,
  ) =>
    indexKnowledgeDocument({
      tenantId,
      homeId,
      title,
      body: "text",
      labelKeys: type === "web" ? [] : ["k"],
      source: { type, externalId: url ?? title, url },
      repository: documents,
      generationRepository: generations,
    });
  const page = "https://docs.github.com/a";
  await add("t", "_company", "company page", "web", page);
  await add("t", "_company", "company note", "manual");
  await add("t", "one", "one note", "manual");
  await add("t", "two", "two page", "web", "https://docs.github.com/b");
  await add("other", "_company", "other company", "web", "https://docs.github.com/c");
  const titles = async (homeId: string, includeReferences = true) => {
    const result = await searchDocumentsByLabels({
      tenantId: "t",
      homeId,
      labelKeys: ["k"],
      includeReferences,
      repository: documents,
      generationRepository: generations,
    });
    assert.ok("hits" in result);
    return result.hits.map((hit) => hit.document.title);
  };
  assert.deepEqual(await titles("one"), ["one note", "company page"]);
  assert.deepEqual(await titles("one", false), ["one note"]);
  assert.deepEqual(await titles("two"), ["two page", "company page"]);

  // Registered in both places, the product's own copy is used once.
  await add("t", "one", "own copy", "web", page);
  assert.deepEqual(await titles("one"), ["one note", "own copy"]);
});
