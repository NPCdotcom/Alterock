import assert from "node:assert/strict";
import test from "node:test";
import type { InquiryRecord } from "../intake/types.js";
import { CatalogLabelAssigner } from "../taxonomy/catalog-label-assigner.js";
import { InMemoryTaxonomyRepository } from "../taxonomy/in-memory-taxonomy-repository.js";
import { DEFAULT_TAXONOMY_SEED } from "../taxonomy/seed-default-catalog.js";
import {
  AzureOpenAILabelAssigner,
  createLabelAssignerFromEnv,
  resolveLabelAssignerMode,
} from "./azure-openai-label-assigner.js";

const inquiry: InquiryRecord = {
  inquiryId: "inq-1",
  tenantId: "debug",
  spaceKey: "npcdotcom",
  projectKey: "SIKUTTAR",
  issueKey: "SIKUTTAR-9",
  naturalKey: "debug:SIKUTTAR:SIKUTTAR-9",
  productIds: ["sikuttar"],
  shareScope: "company",
  githubTarget: {
    provider: "github",
    repository: "NPCdotcom/Sikuttar",
  },
  title: "ログインできない不具合",
  body: "パスワード認証でエラーが出ます",
  sourceUrl: "https://npcdotcom.backlog.com/view/SIKUTTAR-9",
  createdBy: "user-1",
  sourceCreatedAt: "2026-12-15T00:00:00.000Z",
  classificationStatus: "pending",
  labelConfirmationStatus: "none",
  state: "classification_pending",
  labels: [],
  schemaVersion: "InquiryAccepted.v1",
  createdAt: "2026-12-15T00:00:00.000Z",
  updatedAt: "2026-12-15T00:00:00.000Z",
};

async function seedTaxonomy() {
  const repository = new InMemoryTaxonomyRepository();
  await repository.createCatalog({
    home: { tenantId: "debug", homeId: "sikuttar" },
    labels: DEFAULT_TAXONOMY_SEED,
    now: "2026-12-15T00:00:00.000Z",
  });
  return repository;
}

test("resolveLabelAssignerMode defaults to catalog", () => {
  assert.equal(resolveLabelAssignerMode(undefined), "catalog");
  assert.equal(resolveLabelAssignerMode("azure_openai"), "azure_openai");
  assert.equal(resolveLabelAssignerMode("AZURE_OPENAI"), "azure_openai");
});

test("AzureOpenAILabelAssigner keeps only active taxonomy keys", async () => {
  const repository = await seedTaxonomy();
  const assigner = new AzureOpenAILabelAssigner({
    repository,
    endpoint: "https://example.openai.azure.com",
    apiKey: "key",
    deployment: "gpt-4o-mini",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  { labelKey: "topic.defect", confidence: 0.91 },
                  { labelKey: "area.auth", confidence: 0.88 },
                  { labelKey: "topic.invented", confidence: 0.99 },
                  { labelKey: "topic.general", confidence: 0.4 },
                ]),
              },
            },
          ],
        }),
        { status: 200 },
      ),
  });

  const labels = await assigner.assignLabels({ inquiry });
  assert.deepEqual(
    labels.map((label) => label.labelKey).sort(),
    ["area.auth", "topic.defect", "topic.general"],
  );
  assert.ok(labels.every((label) => label.labelId.includes(":")));
  assert.ok(!labels.some((label) => label.labelKey === "topic.invented"));
});

test("AzureOpenAILabelAssigner falls back to catalog on HTTP failure", async () => {
  const repository = await seedTaxonomy();
  const assigner = new AzureOpenAILabelAssigner({
    repository,
    endpoint: "https://example.openai.azure.com",
    apiKey: "key",
    deployment: "gpt-4o-mini",
    fallback: new CatalogLabelAssigner(repository),
    fetchImpl: async () => new Response("boom", { status: 500 }),
  });

  const labels = await assigner.assignLabels({ inquiry });
  assert.ok(labels.some((label) => label.labelKey === "topic.general"));
  assert.ok(labels.some((label) => label.labelKey === "topic.defect"));
  assert.ok(labels.some((label) => label.labelKey === "area.auth"));
});

test("createLabelAssignerFromEnv uses catalog without AOAI config", () => {
  const repository = new InMemoryTaxonomyRepository();
  const assigner = createLabelAssignerFromEnv(
    {
      LABEL_ASSIGNER: "azure_openai",
    },
    { repository },
  );
  assert.ok(assigner instanceof CatalogLabelAssigner);
});

test("createLabelAssignerFromEnv builds Azure assigner when configured", () => {
  const repository = new InMemoryTaxonomyRepository();
  const assigner = createLabelAssignerFromEnv(
    {
      LABEL_ASSIGNER: "azure_openai",
      AZURE_OPENAI_ENDPOINT: "https://example.openai.azure.com",
      AZURE_OPENAI_API_KEY: "key",
      AZURE_OPENAI_DEPLOYMENT: "gpt-4o-mini",
    },
    { repository },
  );
  assert.ok(assigner instanceof AzureOpenAILabelAssigner);
});
