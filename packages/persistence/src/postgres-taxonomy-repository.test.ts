import assert from "node:assert/strict";
import test from "node:test";
import {
  CatalogLabelAssigner,
  DEFAULT_TAXONOMY_SEED,
  ensureTaxonomyCatalog,
} from "@alterock/domain";
import { newDb } from "pg-mem";
import { applyTaxonomyMigrations } from "./migrate-taxonomy-schema.js";
import { PostgresTaxonomyRepository } from "./postgres-taxonomy-repository.js";

async function createRepo() {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  await applyTaxonomyMigrations(pool, "2026-12-10T00:00:00.000Z");
  return new PostgresTaxonomyRepository(pool);
}

const home = { tenantId: "alterbooth", homeId: "_company" };

test("Postgres EnsureTaxonomyCatalog is idempotent", async () => {
  const repository = await createRepo();
  const first = await ensureTaxonomyCatalog({
    home,
    repository,
    now: "2026-12-10T00:00:00.000Z",
  });
  const second = await ensureTaxonomyCatalog({
    home,
    repository,
    now: "2026-12-10T00:01:00.000Z",
  });
  assert.equal(first.kind, "created");
  assert.equal(second.kind, "existing");
  assert.equal(first.catalog.labels.length, DEFAULT_TAXONOMY_SEED.length);
  assert.equal(
    second.catalog.version.taxonomyVersionId,
    first.catalog.version.taxonomyVersionId,
  );
});

test("Postgres CatalogLabelAssigner uses persisted catalog", async () => {
  const repository = await createRepo();
  const assigner = new CatalogLabelAssigner(repository);
  const labels = await assigner.assignLabels({
    inquiry: {
      inquiryId: "inq-pg-1",
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-1",
      naturalKey: "alterbooth:ALTER:SUPPORT:SUPPORT-1",
      productIds: [],
      shareScope: "company",
      githubTarget: { provider: "github", repository: "NPCdotcom/Alterock" },
      title: "billing invoice error",
      body: "請求の不具合",
      sourceUrl: "https://example",
      createdBy: null,
      sourceCreatedAt: null,
      classificationStatus: "pending",
      labelConfirmationStatus: "none",
      state: "classification_pending",
      labels: [],
      schemaVersion: "InquiryAccepted.v1",
      createdAt: "2026-12-10T00:00:00.000Z",
    },
  });
  assert.ok(labels.some((label) => label.labelKey === "area.billing"));
  assert.ok(labels.some((label) => label.labelKey === "topic.defect"));
});
