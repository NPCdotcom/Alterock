import assert from "node:assert/strict";
import test from "node:test";
import {
  InMemoryKnowledgeDocumentRepository,
  InMemoryKnowledgeGenerationRepository,
  InMemoryTaxonomyRepository,
} from "@alterock/domain";
import { handleIndexKnowledgeDocument } from "./retrieval-handler.js";
import {
  handleActivateKnowledgeGeneration,
  handleAlignKnowledgeGenerationLabels,
  handleCreateKnowledgeGenerationSuccessor,
  handleDeprecateTaxonomyLabel,
  handleGetTaxonomy,
  handleListKnowledgeGenerations,
  handleMergeTaxonomyLabels,
  handleReindexKnowledgeGeneration,
} from "./knowledge-maintenance-handler.js";
import { handleSearchByLabels } from "./retrieval-handler.js";

function makeDeps() {
  return {
    taxonomy: new InMemoryTaxonomyRepository(),
    documents: new InMemoryKnowledgeDocumentRepository(),
    generations: new InMemoryKnowledgeGenerationRepository(),
    defaultTenantId: "debug",
  };
}

test("AC1 index rejects unknown taxonomy keys", async () => {
  const maintenance = makeDeps();
  const rejected = await handleIndexKnowledgeDocument(
    {
      tenantId: "debug",
      homeId: "sikuttar",
      title: "bad",
      body: "x",
      labelKeys: ["topic.unknown"],
      source: { type: "manual", externalId: "bad-1" },
    },
    {
      documents: maintenance.documents,
      generations: maintenance.generations,
      taxonomy: maintenance.taxonomy,
      defaultTenantId: "debug",
    },
  );
  assert.equal(rejected.status, 400);
});

test("AC2 GET taxonomy seeds active labels", async () => {
  const deps = makeDeps();
  const result = await handleGetTaxonomy(
    { tenantId: "debug", homeId: "sikuttar" },
    deps,
  );
  assert.equal(result.status, 200);
  assert.ok(result.body.labels.some((label) => label.key === "topic.general"));
  assert.ok(result.body.labels.every((label) => label.status === "active" || label.status === "deprecated" || label.status === "merged"));
});

test("AC3 deprecate and merge publish a new taxonomy version", async () => {
  const deps = makeDeps();
  const before = await handleGetTaxonomy(
    { tenantId: "debug", homeId: "sikuttar" },
    deps,
  );
  const deprecated = await handleDeprecateTaxonomyLabel(
    { tenantId: "debug", homeId: "sikuttar", labelKey: "severity.p1" },
    deps,
  );
  assert.equal(deprecated.status, 200);
  if (deprecated.status !== 200) {
    return;
  }
  assert.equal(deprecated.body.status, "applied");
  assert.ok(deprecated.body.taxonomy.version > before.body.version);

  const merged = await handleMergeTaxonomyLabels(
    {
      tenantId: "debug",
      homeId: "sikuttar",
      fromKey: "area.billing",
      intoKey: "topic.general",
    },
    deps,
  );
  assert.equal(merged.status, 200);
  if (merged.status !== 200) {
    return;
  }
  const billing = merged.body.taxonomy.labels.find(
    (label) => label.key === "area.billing",
  );
  assert.equal(billing?.status, "merged");
  assert.equal(billing?.mergedIntoKey, "topic.general");
});

test("AC4/AC5 reindex draft stays hidden until activate; align rewrites merged keys", async () => {
  const deps = makeDeps();
  const indexed = await handleIndexKnowledgeDocument(
    {
      tenantId: "debug",
      homeId: "sikuttar",
      title: "API note",
      body: "endpoint",
      labelKeys: ["area.api"],
      source: { type: "manual", externalId: "api-note" },
    },
    {
      documents: deps.documents,
      generations: deps.generations,
      taxonomy: deps.taxonomy,
      defaultTenantId: "debug",
    },
  );
  assert.equal(indexed.status, 200);

  const merged = await handleMergeTaxonomyLabels(
    {
      tenantId: "debug",
      homeId: "sikuttar",
      fromKey: "area.api",
      intoKey: "topic.general",
    },
    deps,
  );
  assert.equal(merged.status, 200);

  const listed = await handleListKnowledgeGenerations(
    { tenantId: "debug", homeId: "sikuttar" },
    deps,
  );
  const active = listed.body.generations.find((item) => item.state === "active");
  assert.ok(active);

  const successor = await handleCreateKnowledgeGenerationSuccessor(
    { tenantId: "debug", homeId: "sikuttar" },
    deps,
  );
  assert.equal(successor.status, 200);
  if (successor.status !== 200) {
    return;
  }

  const reindexed = await handleReindexKnowledgeGeneration(
    successor.body.generation.generationId,
    {},
    deps,
  );
  assert.equal(reindexed.status, 200);

  const aligned = await handleAlignKnowledgeGenerationLabels(
    successor.body.generation.generationId,
    deps,
  );
  assert.equal(aligned.status, 200);
  if (aligned.status !== 200) {
    return;
  }
  assert.equal(aligned.body.updated, 1);

  const liveSearch = await handleSearchByLabels(
    {
      tenantId: "debug",
      homeId: "sikuttar",
      labelKeys: ["area.api"],
    },
    {
      documents: deps.documents,
      generations: deps.generations,
      defaultTenantId: "debug",
    },
  );
  assert.equal(liveSearch.status, 200);
  if (liveSearch.status !== 200) {
    return;
  }
  assert.equal(liveSearch.body.hits.length, 1);

  const activated = await handleActivateKnowledgeGeneration(
    successor.body.generation.generationId,
    {},
    deps,
  );
  assert.equal(activated.status, 200);

  const after = await handleSearchByLabels(
    {
      tenantId: "debug",
      homeId: "sikuttar",
      labelKeys: ["topic.general"],
    },
    {
      documents: deps.documents,
      generations: deps.generations,
      defaultTenantId: "debug",
    },
  );
  assert.equal(after.status, 200);
  if (after.status !== 200) {
    return;
  }
  assert.equal(after.body.hits.length, 1);
});
