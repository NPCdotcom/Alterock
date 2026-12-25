import assert from "node:assert/strict";
import test from "node:test";
import { InMemoryLabelDocumentRepository } from "../documents/in-memory-label-document-repository.js";
import { importInquiries } from "../intake/import-inquiries.js";
import { InMemoryIntakeRepository } from "../intake/in-memory-repository.js";
import { InMemoryKnowledgeGenerationRepository } from "../knowledge/in-memory-knowledge-generation-repository.js";
import { InMemoryKnowledgeDocumentRepository } from "../retrieval/in-memory-document-repository.js";
import { deprecateTaxonomyLabel } from "./edit-taxonomy.js";
import { InMemoryTaxonomyProposalRepository } from "./in-memory-proposal-repository.js";
import { InMemoryTaxonomyRepository } from "./in-memory-taxonomy-repository.js";
import {
  AzureOpenAITaxonomyProposer,
  createTaxonomyProposerFromEnv,
  type TaxonomyProposer,
  type TaxonomyProposerInput,
} from "./taxonomy-proposer.js";
import {
  applyTaxonomyProposal,
  dismissTaxonomyProposal,
  runNextTaxonomyProposal,
} from "./taxonomy-proposals.js";

const home = { tenantId: "debug", homeId: "sikuttar" };
const T = "2026-12-25T00:00:00.000Z";

const GOOD = [
  { kind: "add", key: "area.search", displayName: "検索", aliases: ["さがす"], matchHints: ["検索"], reason: "r", examples: ["Q1", "Q2", "Q9"] },
  { kind: "merge", key: "topic.defect", intoKey: "area.search", reason: "r", examples: [] },
  { kind: "alias", key: "area.auth", aliases: ["ログイン", "login"], reason: "r", examples: ["Q1"] },
  { kind: "deprecate", key: "severity.p1", reason: "r", examples: [] },
];
const BAD = [
  null,
  "text",
  { kind: "add", key: "area.auth", displayName: "重複", examples: ["Q1"] },
  { kind: "add", key: "Bad Key", displayName: "形式", examples: ["Q1"] },
  { kind: "add", key: "area.made-up", displayName: "例が1件", examples: ["Q1", "Q99"] },
  { kind: "deprecate", key: "topic.general", examples: [] },
  { kind: "merge", key: "area.api", intoKey: "area.none", examples: [] },
  { kind: "merge", key: "area.api", intoKey: "severity.p1", examples: [] },
  { kind: "drop-table", key: "area.api" },
];

async function setup(raw: unknown[] | Error = [...GOOD, ...BAD]) {
  const seen: TaxonomyProposerInput[] = [];
  const proposer: TaxonomyProposer = {
    model: "test",
    async propose(input) {
      seen.push(input);
      if (raw instanceof Error) throw raw;
      return raw;
    },
  };
  const deps = {
    proposals: new InMemoryTaxonomyProposalRepository(),
    taxonomy: new InMemoryTaxonomyRepository(),
    inquiries: new InMemoryIntakeRepository(),
    documents: new InMemoryKnowledgeDocumentRepository(),
    generations: new InMemoryKnowledgeGenerationRepository(),
    proposer: proposer as TaxonomyProposer | null,
  };
  const add = (tenantHome: typeof home, ids: string[]) =>
    importInquiries({
      ...tenantHome,
      githubTarget: { provider: "github", repository: "o/r" },
      items: ids.map((externalId) => ({ externalId, title: externalId, body: "x".repeat(900) })),
      actor: "user:a",
      repository: deps.inquiries,
      answers: new InMemoryLabelDocumentRepository(deps.documents),
      now: T,
    });
  await add(home, ["one", "two"]);
  await add({ ...home, homeId: "_company" }, ["other home"]);
  await deps.proposals.createProposal({ home, createdBy: "user:a", now: T });
  return { deps, seen, add };
}

test("importing copies nothing to GitHub and asks for no labels", async () => {
  const { deps, add } = await setup();
  assert.deepEqual(await add(home, ["one", "three"]), { created: 1, skipped: 1, answers: 0 });
  assert.equal(deps.inquiries.jobs.size, 0);
  assert.equal(deps.inquiries.outbox.length, 0);
  const inquiryIds = [...deps.inquiries.inquiries.keys()];
  const queue = { inquiryIds, correlationId: "c", now: T };
  assert.equal(await deps.inquiries.queueClassification(queue), 4);
  assert.equal(await deps.inquiries.queueClassification(queue), 0);
  assert.equal(deps.inquiries.jobs.size, 0);
});

test("a proposal keeps only usable changes and leaves labels alone", async () => {
  const { deps, seen } = await setup();
  const result = await runNextTaxonomyProposal(deps);
  assert.equal(result.kind, "ready");
  assert.ok(result.kind === "ready");
  assert.deepEqual(
    result.proposal.changes.map((change) => `${change.changeId} ${change.kind} ${change.key}`),
    ["c1 add area.search", "c2 merge topic.defect", "c3 alias area.auth", "c4 deprecate severity.p1"],
  );
  assert.deepEqual(result.dropped, [
    "add area.auth: key already used",
    "add Bad Key: bad key or no name",
    "add area.made-up: 1 usable examples",
    "deprecate topic.general: label must stay",
    "merge area.api: no label to merge into",
    "merge area.api: no label to merge into",
    "drop-table area.api: unknown kind",
  ]);
  assert.equal(result.proposal.changes[0]?.exampleInquiryIds.length, 2);
  assert.equal(seen[0]?.inquiries.length, 2);
  assert.equal(seen[0]?.inquiries[0]?.body.length, 600);
  const catalog = await deps.taxonomy.getActiveCatalog(home);
  assert.equal(catalog?.version.version, 1);
  assert.equal((await runNextTaxonomyProposal(deps)).kind, "idle");
});

test("a topic that a current label covers becomes other names for that label", async () => {
  const login = { kind: "add", key: "area.login", displayName: "ログイン", aliases: ["認証", "OAuth"], reason: "r", examples: ["Q1", "Q2"] };
  const { deps } = await setup([login]);
  const result = await runNextTaxonomyProposal(deps);
  assert.ok(result.kind === "ready");
  const [change, ...rest] = result.proposal.changes;
  assert.equal(rest.length, 0);
  assert.ok(change?.kind === "alias");
  assert.equal(change.key, "area.auth");
  assert.deepEqual(change.aliases, ["ログイン", "OAuth"]);

  // Replacing the current label on purpose is kept as suggested.
  const other = await setup([login, { kind: "merge", key: "area.auth", intoKey: "area.login" }]);
  const replaced = await runNextTaxonomyProposal(other.deps);
  assert.ok(replaced.kind === "ready");
  assert.deepEqual(replaced.proposal.changes.map(({ kind }) => kind), ["add", "merge"]);
});

test("match words that mostly appear elsewhere are dropped", async () => {
  const { deps, add } = await setup([
    { kind: "add", key: "area.count", displayName: "件数", matchHints: ["one", "x"], reason: "r", examples: ["Q1", "Q2"] },
  ]);
  await add(home, ["three", "four", "five"]);
  const result = await runNextTaxonomyProposal(deps);
  assert.ok(result.kind === "ready");
  const [change] = result.proposal.changes;
  // Every body holds "x"; only one inquiry holds "one".
  assert.ok(change?.kind === "add");
  assert.deepEqual(change.matchHints, ["one"]);
});

test("only selected changes are applied, as one version, with the edited name", async () => {
  const { deps } = await setup();
  const ran = await runNextTaxonomyProposal(deps);
  assert.ok(ran.kind === "ready");
  const { proposalId } = ran.proposal;
  const apply = (selected: Array<{ changeId: string; displayName?: string }>) =>
    applyTaxonomyProposal({ ...deps, proposalId, selected, actor: "user:b", now: T });

  assert.equal((await apply([])).kind, "rejected");
  assert.equal((await apply([{ changeId: "nope" }])).kind, "rejected");
  // The merge target is a new label that was not selected.
  assert.equal((await apply([{ changeId: "c2" }])).kind, "rejected");

  const applied = await apply([
    { changeId: "c1", displayName: "検索と表示" },
    { changeId: "c2" },
  ]);
  assert.ok(applied.kind === "applied");
  assert.equal(applied.catalog.version.version, 2);
  const byKey = new Map(applied.catalog.labels.map((label) => [label.key, label]));
  assert.equal(byKey.get("area.search")?.displayName, "検索と表示");
  assert.ok(byKey.get("area.search")?.aliases.includes("topic.defect"));
  assert.equal(byKey.get("topic.defect")?.mergedIntoKey, "area.search");
  assert.equal(byKey.get("severity.p1")?.status, "active");
  assert.equal(applied.proposal.decidedBy, "user:b");
  assert.equal((await apply([{ changeId: "c1" }])).kind, "conflict");
});

test("a proposal goes stale when labels change after it was made", async () => {
  const { deps } = await setup();
  const ran = await runNextTaxonomyProposal(deps);
  assert.ok(ran.kind === "ready");
  await deprecateTaxonomyLabel({ home, labelKey: "area.api", repository: deps.taxonomy });
  const input = { ...deps, proposalId: ran.proposal.proposalId, actor: "user:b" };
  const result = await applyTaxonomyProposal({ ...input, selected: [{ changeId: "c1" }] });
  assert.equal(result.kind, "conflict");
  assert.equal((await dismissTaxonomyProposal(input)).kind, "dismissed");
  const next = await deps.proposals.createProposal({ home, createdBy: "user:a", now: T });
  assert.equal(next.outcome, "created");
});

test("a failed AI call is reported, not replaced by a guess or retried", async () => {
  const { deps, seen } = await setup(new Error("azure openai http 500"));
  const result = await runNextTaxonomyProposal(deps);
  assert.ok(result.kind === "failed");
  assert.match(result.proposal.error ?? "", /500/);
  assert.equal((await runNextTaxonomyProposal(deps)).kind, "idle");
  assert.equal(seen.length, 1);

  const unset = await setup();
  const missing = await runNextTaxonomyProposal({ ...unset.deps, proposer: null });
  assert.ok(missing.kind === "failed");
  assert.equal(createTaxonomyProposerFromEnv({}), null);
});

test("a stopped worker is retried once, and a second worker cannot take over early", async () => {
  const { deps, seen } = await setup();
  const at = (minutes: number) => new Date(Date.parse(T) + minutes * 60_000).toISOString();
  const hang = { ...deps, proposer: { model: "t", propose: () => new Promise<never>(() => {}) } };
  const stop = async (minutes: number) => {
    void runNextTaxonomyProposal({ ...hang, clock: () => at(minutes) });
    await new Promise((resolve) => setImmediate(resolve));
  };
  await stop(0);
  assert.equal((await runNextTaxonomyProposal({ ...deps, clock: () => at(1) })).kind, "idle");
  await stop(6);
  const last = await runNextTaxonomyProposal({ ...deps, clock: () => at(12) });
  assert.ok(last.kind === "failed");
  assert.equal(seen.length, 0);
});

test("the AI answer is read from fenced JSON, and a cut-off answer is an error", async () => {
  const reply = (content: string, finish_reason = "stop") =>
    new AzureOpenAITaxonomyProposer({
      endpoint: "https://x/",
      apiKey: "k",
      deployment: "d",
      fetchImpl: (async () =>
        Response.json({ choices: [{ finish_reason, message: { content } }] })) as typeof fetch,
    }).propose({ labels: [], inquiries: [] });
  assert.deepEqual(await reply('```json\n{"changes":[1]}\n```'), [1]);
  await assert.rejects(reply('{"changes":[1]}', "length"), /cut off/);
  await assert.rejects(reply("sorry"), /missing JSON/);
});
