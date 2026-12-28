import assert from "node:assert/strict";
import test from "node:test";
import { InMemoryKnowledgeGenerationRepository } from "../knowledge/in-memory-knowledge-generation-repository.js";
import { ensureKnowledgeGeneration } from "../knowledge/ensure-knowledge-generation.js";
import {
  activateKnowledgeGeneration,
  createKnowledgeGenerationSuccessor,
} from "../knowledge/switch-knowledge-generation.js";
import { deprecateTaxonomyLabel, mergeTaxonomyLabels } from "../taxonomy/edit-taxonomy.js";
import { InMemoryTaxonomyRepository } from "../taxonomy/in-memory-taxonomy-repository.js";
import { alignGenerationDocumentLabels } from "./align-generation-document-labels.js";
import { indexKnowledgeDocument } from "./index-knowledge-document.js";
import { InMemoryKnowledgeDocumentRepository } from "./in-memory-document-repository.js";
import { reindexDocumentsIntoGeneration } from "./reindex-documents-into-generation.js";
import { searchDocumentsByLabels } from "./search-documents-by-labels.js";

const home = { tenantId: "debug", homeId: "sikuttar" };

test("AC1 index rejects labelKeys outside active taxonomy", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const taxonomy = new InMemoryTaxonomyRepository();
  const rejected = await indexKnowledgeDocument({
    tenantId: home.tenantId,
    homeId: home.homeId,
    title: "Unknown label",
    body: "x",
    labelKeys: ["topic.unknown"],
    source: { type: "manual", externalId: "unknown-1" },
    repository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });
  assert.equal(rejected.kind, "rejected");
});

test("AC5 draft generation aligns merged labels; active search stays until activate", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const taxonomy = new InMemoryTaxonomyRepository();
  await indexKnowledgeDocument({
    tenantId: home.tenantId,
    homeId: home.homeId,
    title: "API note",
    body: "endpoint",
    labelKeys: ["area.api"],
    source: { type: "manual", externalId: "api-note" },
    repository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });
  const merged = await mergeTaxonomyLabels({
    home,
    fromKey: "area.api",
    intoKey: "topic.general",
    repository: taxonomy,
  });
  assert.equal(merged.kind, "applied");

  const active = await ensureKnowledgeGeneration({
    home,
    repository: generations,
  });
  const successor = await createKnowledgeGenerationSuccessor({
    home,
    repository: generations,
  });
  assert.equal(successor.kind, "created");
  const reindexed = await reindexDocumentsIntoGeneration({
    sourceGenerationId: active.generation.generationId,
    targetGenerationId: successor.generation.generationId,
    documentRepository: documents,
    generationRepository: generations,
  });
  assert.equal(reindexed.kind, "reindexed");

  const aligned = await alignGenerationDocumentLabels({
    generationId: successor.generation.generationId,
    documentRepository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });
  assert.equal(aligned.kind, "aligned");
  if (aligned.kind !== "aligned") {
    return;
  }
  assert.equal(aligned.updated, 1);

  const beforeActivate = await searchDocumentsByLabels({
    tenantId: home.tenantId,
    homeId: home.homeId,
    labelKeys: ["area.api"],
    repository: documents,
    generationRepository: generations,
  });
  assert.ok(!("kind" in beforeActivate));
  if ("kind" in beforeActivate) {
    return;
  }
  assert.equal(beforeActivate.hits.length, 1);

  const draftSearch = await searchDocumentsByLabels({
    tenantId: home.tenantId,
    homeId: home.homeId,
    generationId: successor.generation.generationId,
    labelKeys: ["topic.general"],
    repository: documents,
    generationRepository: generations,
  });
  assert.ok(!("kind" in draftSearch));
  if ("kind" in draftSearch) {
    return;
  }
  assert.equal(draftSearch.hits.length, 1);
  assert.deepEqual(draftSearch.hits[0]?.document.labelKeys, ["topic.general"]);
});

test("align rejects active generation", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const taxonomy = new InMemoryTaxonomyRepository();
  const active = await ensureKnowledgeGeneration({
    home,
    repository: generations,
  });
  const rejected = await alignGenerationDocumentLabels({
    generationId: active.generation.generationId,
    documentRepository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });
  assert.equal(rejected.kind, "rejected");
});

test("deprecated labels are dropped on draft align", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const taxonomy = new InMemoryTaxonomyRepository();
  await indexKnowledgeDocument({
    tenantId: home.tenantId,
    homeId: home.homeId,
    title: "Billing note",
    body: "invoice",
    labelKeys: ["area.billing", "topic.general"],
    source: { type: "manual", externalId: "billing-note" },
    repository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });
  const deprecated = await deprecateTaxonomyLabel({
    home,
    labelKey: "area.billing",
    repository: taxonomy,
  });
  assert.equal(deprecated.kind, "applied");
  const active = await ensureKnowledgeGeneration({
    home,
    repository: generations,
  });
  const successor = await createKnowledgeGenerationSuccessor({
    home,
    repository: generations,
  });
  assert.equal(successor.kind, "created");
  await reindexDocumentsIntoGeneration({
    sourceGenerationId: active.generation.generationId,
    targetGenerationId: successor.generation.generationId,
    documentRepository: documents,
    generationRepository: generations,
  });
  const aligned = await alignGenerationDocumentLabels({
    generationId: successor.generation.generationId,
    documentRepository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });
  assert.equal(aligned.kind, "aligned");
  const draftDocs = await documents.listVisibleDocuments({
    tenantId: home.tenantId,
    homeId: home.homeId,
    generationId: successor.generation.generationId,
  });
  assert.deepEqual(draftDocs[0]?.labelKeys, ["topic.general"]);
});

test("activation refuses an empty generation and documents without an active label", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const taxonomy = new InMemoryTaxonomyRepository();
  await indexKnowledgeDocument({
    ...home,
    title: "P1 note",
    body: "x",
    labelKeys: ["severity.p1"],
    source: { type: "manual", externalId: "p1" },
    repository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });
  const active = await ensureKnowledgeGeneration({ home, repository: generations });
  const successor = await createKnowledgeGenerationSuccessor({
    home,
    repository: generations,
  });
  assert.equal(successor.kind, "created");
  if (successor.kind !== "created") {
    return;
  }
  const generationId = successor.generation.generationId;
  const activate = (force?: boolean) =>
    activateKnowledgeGeneration({
      generationId,
      repository: generations,
      documentRepository: documents,
      taxonomyRepository: taxonomy,
      force,
    });

  const empty = await activate();
  assert.equal(empty.kind, "incomplete");
  assert.deepEqual(empty.kind === "incomplete" && empty.missingTitles, ["P1 note"]);

  await reindexDocumentsIntoGeneration({
    sourceGenerationId: active.generation.generationId,
    targetGenerationId: generationId,
    documentRepository: documents,
    generationRepository: generations,
  });
  await deprecateTaxonomyLabel({
    home,
    labelKey: "severity.p1",
    repository: taxonomy,
  });
  const aligned = await alignGenerationDocumentLabels({
    generationId,
    documentRepository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });
  assert.equal(aligned.kind, "aligned");
  if (aligned.kind === "aligned") {
    assert.equal(aligned.skipped, 1);
    assert.equal(aligned.skippedDocuments[0]?.title, "P1 note");
  }
  const unlabeled = await activate();
  assert.equal(unlabeled.kind, "incomplete");
  assert.deepEqual(
    unlabeled.kind === "incomplete" && unlabeled.unlabeledTitles,
    ["P1 note"],
  );
  const stillActive = await generations.getActiveGeneration(home);
  assert.equal(stillActive?.generationId, active.generation.generationId);

  assert.equal((await activate(true)).kind, "activated");
});

test("a registered page without labels does not stop a switch", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const taxonomy = new InMemoryTaxonomyRepository();
  await indexKnowledgeDocument({
    ...home,
    title: "クローン",
    body: "手順",
    labelKeys: [],
    source: { type: "web", externalId: "https://docs.github.com/a" },
    repository: documents,
    generationRepository: generations,
  });
  const active = await ensureKnowledgeGeneration({ home, repository: generations });
  const successor = await createKnowledgeGenerationSuccessor({
    home,
    repository: generations,
  });
  assert.equal(successor.kind, "created");
  const generationId = successor.generation.generationId;
  await reindexDocumentsIntoGeneration({
    sourceGenerationId: active.generation.generationId,
    targetGenerationId: generationId,
    documentRepository: documents,
    generationRepository: generations,
  });
  const aligned = await alignGenerationDocumentLabels({
    generationId,
    documentRepository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });
  assert.ok(aligned.kind === "aligned" && aligned.skipped === 0);
  const switched = await activateKnowledgeGeneration({
    generationId,
    repository: generations,
    documentRepository: documents,
    taxonomyRepository: taxonomy,
  });
  assert.equal(switched.kind, "activated");
});
