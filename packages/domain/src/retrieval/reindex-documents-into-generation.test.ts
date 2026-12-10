import assert from "node:assert/strict";
import test from "node:test";
import { ensureKnowledgeGeneration } from "../knowledge/ensure-knowledge-generation.js";
import { InMemoryKnowledgeGenerationRepository } from "../knowledge/in-memory-knowledge-generation-repository.js";
import {
  activateKnowledgeGeneration,
  createKnowledgeGenerationSuccessor,
} from "../knowledge/switch-knowledge-generation.js";
import { indexKnowledgeDocument } from "./index-knowledge-document.js";
import { InMemoryKnowledgeDocumentRepository } from "./in-memory-document-repository.js";
import { reindexDocumentsIntoGeneration } from "./reindex-documents-into-generation.js";
import { searchDocumentsByLabels } from "./search-documents-by-labels.js";

const home = { tenantId: "alterbooth", homeId: "_company" };

test("AC1 index binds document to active generation", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const ensured = await ensureKnowledgeGeneration({
    home,
    repository: generations,
    now: "2026-12-10T07:00:00.000Z",
  });
  assert.equal(ensured.kind, "created");

  const indexed = await indexKnowledgeDocument({
    tenantId: home.tenantId,
    homeId: home.homeId,
    title: "Auth FAQ",
    body: "password reset",
    labelKeys: ["area.auth"],
    source: { type: "wiki", externalId: "faq-auth" },
    repository: documents,
    generationRepository: generations,
    now: "2026-12-10T07:00:01.000Z",
  });
  assert.equal(indexed.kind, "created");
  if (indexed.kind !== "created") {
    return;
  }
  assert.equal(indexed.document.generationId, ensured.generation.generationId);
  assert.ok(
    indexed.document.naturalKey.includes(ensured.generation.generationId),
  );
});

test("AC2 search returns only active generation documents", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const ensured = await ensureKnowledgeGeneration({
    home,
    repository: generations,
  });
  await indexKnowledgeDocument({
    tenantId: home.tenantId,
    homeId: home.homeId,
    title: "Active FAQ",
    body: "visible",
    labelKeys: ["area.auth"],
    source: { type: "wiki", externalId: "active-faq" },
    repository: documents,
    generationRepository: generations,
  });

  const successor = await createKnowledgeGenerationSuccessor({
    home,
    repository: generations,
  });
  assert.equal(successor.kind, "created");
  if (successor.kind !== "created") {
    return;
  }
  await indexKnowledgeDocument({
    tenantId: home.tenantId,
    homeId: home.homeId,
    title: "Draft FAQ",
    body: "hidden until activate",
    labelKeys: ["area.auth"],
    source: { type: "wiki", externalId: "draft-faq" },
    repository: documents,
    generationRepository: generations,
    generationId: successor.generation.generationId,
  });

  const result = await searchDocumentsByLabels({
    tenantId: home.tenantId,
    homeId: home.homeId,
    labelKeys: ["area.auth"],
    repository: documents,
    generationRepository: generations,
  });
  assert.ok(!("kind" in result));
  if ("kind" in result) {
    return;
  }
  assert.equal(result.criteria.generationId, ensured.generation.generationId);
  assert.equal(result.hits.length, 1);
  assert.equal(result.hits[0]?.document.title, "Active FAQ");
});

test("AC3 reindex copies into draft; active search stays on old generation", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const ensured = await ensureKnowledgeGeneration({
    home,
    repository: generations,
  });
  await indexKnowledgeDocument({
    tenantId: home.tenantId,
    homeId: home.homeId,
    title: "Auth FAQ",
    body: "v1 body",
    labelKeys: ["area.auth"],
    source: { type: "wiki", externalId: "faq-auth" },
    repository: documents,
    generationRepository: generations,
  });
  const successor = await createKnowledgeGenerationSuccessor({
    home,
    repository: generations,
  });
  assert.equal(successor.kind, "created");
  if (successor.kind !== "created") {
    return;
  }

  const reindexed = await reindexDocumentsIntoGeneration({
    sourceGenerationId: ensured.generation.generationId,
    targetGenerationId: successor.generation.generationId,
    documentRepository: documents,
    generationRepository: generations,
    now: "2026-12-10T07:10:00.000Z",
  });
  assert.equal(reindexed.kind, "reindexed");
  if (reindexed.kind !== "reindexed") {
    return;
  }
  assert.equal(reindexed.copied, 1);
  assert.equal(reindexed.updated, 0);

  const activeSearch = await searchDocumentsByLabels({
    tenantId: home.tenantId,
    homeId: home.homeId,
    labelKeys: ["area.auth"],
    repository: documents,
    generationRepository: generations,
  });
  assert.ok(!("kind" in activeSearch));
  if ("kind" in activeSearch) {
    return;
  }
  assert.equal(
    activeSearch.criteria.generationId,
    ensured.generation.generationId,
  );
  assert.equal(activeSearch.hits[0]?.document.body, "v1 body");

  const draftSearch = await searchDocumentsByLabels({
    tenantId: home.tenantId,
    homeId: home.homeId,
    labelKeys: ["area.auth"],
    generationId: successor.generation.generationId,
    repository: documents,
    generationRepository: generations,
  });
  assert.ok(!("kind" in draftSearch));
  if ("kind" in draftSearch) {
    return;
  }
  assert.equal(draftSearch.hits.length, 1);
  assert.equal(
    draftSearch.hits[0]?.document.generationId,
    successor.generation.generationId,
  );
});

test("AC4 after Activate search uses new generation", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const ensured = await ensureKnowledgeGeneration({
    home,
    repository: generations,
  });
  await indexKnowledgeDocument({
    tenantId: home.tenantId,
    homeId: home.homeId,
    title: "Auth FAQ",
    body: "old",
    labelKeys: ["area.auth"],
    source: { type: "wiki", externalId: "faq-auth" },
    repository: documents,
    generationRepository: generations,
  });
  const successor = await createKnowledgeGenerationSuccessor({
    home,
    repository: generations,
  });
  assert.equal(successor.kind, "created");
  if (successor.kind !== "created") {
    return;
  }
  await reindexDocumentsIntoGeneration({
    sourceGenerationId: ensured.generation.generationId,
    targetGenerationId: successor.generation.generationId,
    documentRepository: documents,
    generationRepository: generations,
  });
  await indexKnowledgeDocument({
    tenantId: home.tenantId,
    homeId: home.homeId,
    title: "Auth FAQ",
    body: "new",
    labelKeys: ["area.auth"],
    source: { type: "wiki", externalId: "faq-auth" },
    repository: documents,
    generationRepository: generations,
    generationId: successor.generation.generationId,
  });

  const activated = await activateKnowledgeGeneration({
    generationId: successor.generation.generationId,
    repository: generations,
  });
  assert.equal(activated.kind, "activated");

  const result = await searchDocumentsByLabels({
    tenantId: home.tenantId,
    homeId: home.homeId,
    labelKeys: ["area.auth"],
    repository: documents,
    generationRepository: generations,
  });
  assert.ok(!("kind" in result));
  if ("kind" in result) {
    return;
  }
  assert.equal(
    result.criteria.generationId,
    successor.generation.generationId,
  );
  assert.equal(result.hits.length, 1);
  assert.equal(result.hits[0]?.document.body, "new");
});

test("AC5 indexing into retired generation is rejected", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const ensured = await ensureKnowledgeGeneration({
    home,
    repository: generations,
  });
  const successor = await createKnowledgeGenerationSuccessor({
    home,
    repository: generations,
  });
  assert.equal(successor.kind, "created");
  if (successor.kind !== "created") {
    return;
  }
  const activated = await activateKnowledgeGeneration({
    generationId: successor.generation.generationId,
    repository: generations,
  });
  assert.equal(activated.kind, "activated");

  const rejected = await indexKnowledgeDocument({
    tenantId: home.tenantId,
    homeId: home.homeId,
    title: "Stale",
    body: "no",
    labelKeys: ["area.auth"],
    source: { type: "wiki", externalId: "stale" },
    repository: documents,
    generationRepository: generations,
    generationId: ensured.generation.generationId,
  });
  assert.equal(rejected.kind, "rejected");
  if (rejected.kind !== "rejected") {
    return;
  }
  assert.match(rejected.reason, /retired/);
});
