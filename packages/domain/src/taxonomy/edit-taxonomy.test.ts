import assert from "node:assert/strict";
import test from "node:test";
import { InMemoryAuditRepository } from "../audit/in-memory-audit-repository.js";
import {
  addTaxonomyLabel,
  deprecateTaxonomyLabel,
  mergeTaxonomyLabels,
} from "./edit-taxonomy.js";
import {
  ensureTaxonomyCatalog,
  listActiveTaxonomyLabels,
} from "./ensure-taxonomy-catalog.js";
import { InMemoryTaxonomyRepository } from "./in-memory-taxonomy-repository.js";

const home = { tenantId: "alterbooth", homeId: "_company" };

test("AC1 deprecate publishes successor with deprecated label", async () => {
  const repository = new InMemoryTaxonomyRepository();
  await ensureTaxonomyCatalog({ home, repository, now: "2026-12-10T00:00:00.000Z" });
  const result = await deprecateTaxonomyLabel({
    home,
    labelKey: "severity.p1",
    repository,
    now: "2026-12-10T01:00:00.000Z",
  });
  assert.equal(result.kind, "applied");
  if (result.kind !== "applied") {
    return;
  }
  assert.equal(result.catalog.version.version, 2);
  assert.equal(result.catalog.version.state, "active");
  const deprecated = result.catalog.labels.find((label) => label.key === "severity.p1");
  assert.equal(deprecated?.status, "deprecated");
  assert.equal(repository.versions.size, 2);
});

test("AC2 merge folds from into into and marks merged", async () => {
  const repository = new InMemoryTaxonomyRepository();
  await ensureTaxonomyCatalog({ home, repository });
  const result = await mergeTaxonomyLabels({
    home,
    fromKey: "area.api",
    intoKey: "area.auth",
    repository,
  });
  assert.equal(result.kind, "applied");
  if (result.kind !== "applied") {
    return;
  }
  const from = result.catalog.labels.find((label) => label.key === "area.api");
  const into = result.catalog.labels.find((label) => label.key === "area.auth");
  assert.equal(from?.status, "merged");
  assert.equal(from?.mergedIntoKey, "area.auth");
  assert.equal(into?.status, "active");
  assert.ok(into?.aliases.includes("area.api"));
});

test("AC3 ListActive excludes deprecated and merged", async () => {
  const repository = new InMemoryTaxonomyRepository();
  await ensureTaxonomyCatalog({ home, repository });
  await deprecateTaxonomyLabel({ home, labelKey: "severity.p1", repository });
  await mergeTaxonomyLabels({
    home,
    fromKey: "area.api",
    intoKey: "topic.general",
    repository,
  });
  const active = await listActiveTaxonomyLabels({ home, repository });
  assert.ok(!active.some((label) => label.key === "severity.p1"));
  assert.ok(!active.some((label) => label.key === "area.api"));
  assert.ok(active.every((label) => label.status === "active"));
});

test("AC4 unknown or non-active targets are rejected", async () => {
  const repository = new InMemoryTaxonomyRepository();
  await ensureTaxonomyCatalog({ home, repository });
  const missing = await deprecateTaxonomyLabel({
    home,
    labelKey: "no.such",
    repository,
  });
  assert.equal(missing.kind, "rejected");

  await deprecateTaxonomyLabel({ home, labelKey: "severity.p1", repository });
  const againActiveRequired = await mergeTaxonomyLabels({
    home,
    fromKey: "severity.p1",
    intoKey: "topic.general",
    repository,
  });
  assert.equal(againActiveRequired.kind, "rejected");
});

test("AC5 re-apply is already_applied", async () => {
  const repository = new InMemoryTaxonomyRepository();
  await ensureTaxonomyCatalog({ home, repository });
  const first = await deprecateTaxonomyLabel({
    home,
    labelKey: "severity.p1",
    repository,
  });
  assert.equal(first.kind, "applied");
  const second = await deprecateTaxonomyLabel({
    home,
    labelKey: "severity.p1",
    repository,
  });
  assert.equal(second.kind, "already_applied");

  const mergeFirst = await mergeTaxonomyLabels({
    home,
    fromKey: "area.billing",
    intoKey: "area.auth",
    repository,
  });
  assert.equal(mergeFirst.kind, "applied");
  const mergeSecond = await mergeTaxonomyLabels({
    home,
    fromKey: "area.billing",
    intoKey: "area.auth",
    repository,
  });
  assert.equal(mergeSecond.kind, "already_applied");
});

test("a person adds a label once, under a key and words nothing else uses", async () => {
  const repository = new InMemoryTaxonomyRepository();
  const audits = new InMemoryAuditRepository();
  await ensureTaxonomyCatalog({ home, repository });
  const before = await repository.getActiveCatalog(home);
  const add = (change: Partial<Parameters<typeof addTaxonomyLabel>[0]> = {}) =>
    addTaxonomyLabel({
      home,
      labelKey: "area.development",
      displayName: "開発環境",
      aliases: [" ローカル起動 ", "ローカル起動", ""],
      actor: "tanaka",
      repository,
      audits,
      ...change,
    });
  const taken = before!.labels.find((label) => label.status === "active")!;
  for (const bad of [
    { labelKey: "Development" },
    { labelKey: taken.key },
    { displayName: " " },
    { displayName: ` ${taken.displayName.toUpperCase()}` },
    { aliases: [taken.displayName] },
  ]) {
    assert.equal((await add(bad)).kind, "rejected", JSON.stringify(bad));
  }
  assert.equal(repository.versions.size, 1);

  const result = await add();
  assert.ok(result.kind === "applied");
  assert.equal(result.catalog.labels.length, before!.labels.length + 1);
  const added = result.catalog.labels.find((label) => label.key === "area.development");
  assert.deepEqual(added?.aliases, ["ローカル起動"]);
  assert.equal(added?.status, "active");
  const records = await audits.listByInquiry({
    inquiryId: before!.version.taxonomyVersionId,
  });
  assert.deepEqual(
    records.map(({ action, actor, objectId }) => [action, actor, objectId]),
    [["taxonomy_label.added", "tanaka", "area.development"]],
  );
  assert.equal((await add()).kind, "rejected");
});
