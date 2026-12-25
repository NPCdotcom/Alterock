import assert from "node:assert/strict";
import test from "node:test";
import {
  ensureTenantProductCatalog,
  InMemoryIntakeRepository,
  InMemoryKnowledgeDocumentRepository,
  InMemoryKnowledgeGenerationRepository,
  InMemoryLabelDocumentRepository,
  InMemoryTaxonomyProposalRepository,
  InMemoryTaxonomyRepository,
  InMemoryTenantProductCatalogRepository,
  runNextTaxonomyProposal,
} from "@alterock/domain";
import {
  handleApplyTaxonomyProposal,
  handleClassifyUnlabeled,
  handleGetTaxonomyProposal,
  handleImportInquiries,
  handleRequestTaxonomyProposal,
} from "./taxonomy-proposal-handler.js";

const home = { tenantId: "debug", homeId: "sikuttar" };
const items = ["a", "b"].map((id) => ({ externalId: id, title: `title ${id}`, body: "" }));

async function makeDeps() {
  const catalog = new InMemoryTenantProductCatalogRepository();
  await ensureTenantProductCatalog({ repository: catalog });
  return {
    taxonomy: new InMemoryTaxonomyRepository(),
    proposals: new InMemoryTaxonomyProposalRepository(),
    inquiries: new InMemoryIntakeRepository(),
    catalog,
    labelDocuments: new InMemoryLabelDocumentRepository(
      new InMemoryKnowledgeDocumentRepository(),
    ),
    defaultTenantId: "debug",
    companyGithubRepository: "o/r",
  };
}

test("import, propose, apply and label", async () => {
  const deps = await makeDeps();
  const early = await handleRequestTaxonomyProposal(home, "user:a", deps);
  assert.equal(early.status, 400);

  const imported = await handleImportInquiries({ ...home, items }, "user:a", deps);
  assert.deepEqual(imported.body, { created: 2, skipped: 0, answers: 0 });

  const queued = await handleRequestTaxonomyProposal(home, "user:a", deps);
  assert.equal(queued.status, 202);
  await runNextTaxonomyProposal({
    ...deps,
    documents: new InMemoryKnowledgeDocumentRepository(),
    generations: new InMemoryKnowledgeGenerationRepository(),
    proposer: {
      model: "m",
      propose: async () => [
        { kind: "add", key: "area.search", displayName: "検索", examples: ["Q1", "Q2"], reason: "r" },
      ],
    },
  });
  const shown = await handleGetTaxonomyProposal(home, deps);
  assert.ok(shown.status === 200 && shown.body.proposal);
  assert.equal(shown.body.unlabeledCount, 2);
  assert.equal(shown.body.proposal.changes[0]?.examples.length, 2);

  const { proposalId } = shown.body.proposal;
  const apply = () =>
    handleApplyTaxonomyProposal(proposalId, { changes: [{ changeId: "c1" }] }, "user:b", deps);
  assert.equal((await handleApplyTaxonomyProposal(proposalId, { changes: [] }, "u", deps)).status, 400);
  assert.equal((await apply()).status, 200);
  assert.equal((await apply()).status, 409);
  assert.equal((await handleApplyTaxonomyProposal("none", { changes: [{ changeId: "c1" }] }, "u", deps)).status, 404);

  const labels = await handleClassifyUnlabeled(home, deps);
  assert.deepEqual(labels.body, { queued: 2 });
});

test("import refuses unknown products and broken files", async () => {
  const deps = await makeDeps();
  for (const body of [
    { ...home, homeId: "unknown", items },
    { ...home, items: [] },
    { ...home, items: [{ title: "no id" }] },
    null,
  ]) {
    assert.equal((await handleImportInquiries(body, "user:a", deps)).status, 400);
  }
  assert.equal(deps.inquiries.inquiries.size, 0);
});

test("answers are saved for new and known inquiries, and can be corrected", async () => {
  const deps = await makeDeps();
  await handleImportInquiries({ ...home, items }, "user:a", deps);
  const add = (answer: string) =>
    handleImportInquiries({ ...home, items: [{ ...items[0], answer }] }, "user:a", deps);
  assert.deepEqual((await add("old")).body, { created: 0, skipped: 1, answers: 1 });
  await add("new");
  const saved = await deps.labelDocuments.listReferenceAnswers(home);
  assert.deepEqual(saved.map((item) => item.answer), ["new"]);
});
