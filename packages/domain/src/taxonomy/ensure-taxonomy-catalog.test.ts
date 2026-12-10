import assert from "node:assert/strict";
import test from "node:test";
import { CatalogLabelAssigner } from "./catalog-label-assigner.js";
import {
  ensureTaxonomyCatalog,
  listActiveTaxonomyLabels,
} from "./ensure-taxonomy-catalog.js";
import { InMemoryTaxonomyRepository } from "./in-memory-taxonomy-repository.js";
import { DEFAULT_TAXONOMY_SEED } from "./seed-default-catalog.js";
import type { InquiryRecord } from "../intake/types.js";

const home = { tenantId: "alterbooth", homeId: "_company" };

function inquiry(overrides: Partial<InquiryRecord> = {}): InquiryRecord {
  return {
    inquiryId: "inq-1",
    tenantId: "alterbooth",
    spaceKey: "ALTER",
    projectKey: "SUPPORT",
    issueKey: "SUPPORT-1",
    naturalKey: "alterbooth:ALTER:SUPPORT:SUPPORT-1",
    productIds: [],
    shareScope: "company",
    githubTarget: { provider: "github", repository: "NPCdotcom/Alterock" },
    title: "Login 不具合",
    body: "auth password bug",
    sourceUrl: "https://example",
    createdBy: null,
    sourceCreatedAt: null,
    classificationStatus: "pending",
    labelConfirmationStatus: "none",
    state: "classification_pending",
    labels: [],
    schemaVersion: "InquiryAccepted.v1",
    createdAt: "2026-12-10T00:00:00.000Z",
    ...overrides,
  };
}

test("AC1 Ensure creates seed catalog for home", async () => {
  const repository = new InMemoryTaxonomyRepository();
  const result = await ensureTaxonomyCatalog({
    home,
    repository,
    now: "2026-12-10T00:00:00.000Z",
  });
  assert.equal(result.kind, "created");
  assert.equal(result.catalog.version.state, "active");
  assert.equal(result.catalog.labels.length, DEFAULT_TAXONOMY_SEED.length);
  assert.ok(result.catalog.labels.some((label) => label.key === "topic.defect"));
});

test("AC2 Ensure is idempotent", async () => {
  const repository = new InMemoryTaxonomyRepository();
  const first = await ensureTaxonomyCatalog({ home, repository });
  const second = await ensureTaxonomyCatalog({ home, repository });
  assert.equal(first.kind, "created");
  assert.equal(second.kind, "existing");
  assert.equal(
    second.catalog.version.taxonomyVersionId,
    first.catalog.version.taxonomyVersionId,
  );
  assert.equal(repository.versions.size, 1);
});

test("AC3 ListActive returns only active labels", async () => {
  const repository = new InMemoryTaxonomyRepository();
  await ensureTaxonomyCatalog({ home, repository });
  const active = await listActiveTaxonomyLabels({ home, repository });
  assert.equal(active.length, DEFAULT_TAXONOMY_SEED.length);
  assert.ok(active.every((label) => label.status === "active"));
});

test("AC4 CatalogLabelAssigner matches catalog hints only", async () => {
  const repository = new InMemoryTaxonomyRepository();
  const assigner = new CatalogLabelAssigner(repository);
  const labels = await assigner.assignLabels({ inquiry: inquiry() });
  assert.ok(labels.some((label) => label.labelKey === "topic.general"));
  assert.ok(labels.some((label) => label.labelKey === "topic.defect"));
  assert.ok(labels.some((label) => label.labelKey === "area.auth"));
  assert.ok(labels.every((label) => label.labelId.includes(":")));
  assert.ok(!labels.some((label) => label.labelKey === "area.billing"));
});
