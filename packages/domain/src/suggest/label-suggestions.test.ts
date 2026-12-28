import assert from "node:assert/strict";
import test from "node:test";
import type { AuditRecord } from "../audit/types.js";
import type { AnswerDraftHistoryRecord } from "../draft/types.js";
import type { InquiryRecord } from "../intake/types.js";
import { InMemoryKnowledgeGenerationRepository } from "../knowledge/in-memory-knowledge-generation-repository.js";
import { indexKnowledgeDocument } from "../retrieval/index-knowledge-document.js";
import { InMemoryKnowledgeDocumentRepository } from "../retrieval/in-memory-document-repository.js";
import { InMemoryTaxonomyRepository } from "../taxonomy/in-memory-taxonomy-repository.js";
import { InMemoryLabelSuggestionRepository } from "./in-memory-label-suggestion-repository.js";
import { recordLabelSuggestions } from "./record-label-suggestions.js";
import { summarizeLabelSuggestions } from "./summarize-label-suggestions.js";
import type { LabelSuggestionRecord } from "./types.js";

/** Stands in for the AI: one direction for each topic a text names. */
const TOPICS = ["領収書", "ログイン", "配送"];
const vectorOf = (text: string) => [
  ...TOPICS.map((topic) => (text.includes(topic) ? 1 : 0)),
  0.1,
];

async function world(homes = ["shop"]) {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const taxonomy = new InMemoryTaxonomyRepository();
  const inquiries: InquiryRecord[] = [];
  const suggestions = new InMemoryLabelSuggestionRepository(
    () => inquiries,
    (documentId) =>
      [...documents.documents.values()].find((item) => item.documentId === documentId),
  );
  for (const homeId of homes) {
    await taxonomy.createCatalog({
      home: { tenantId: "t", homeId },
      labels: [
        { key: "receipt", displayName: "領収書", aliases: [], matchHints: [] },
        { key: "auth", displayName: "認証", aliases: [], matchHints: [] },
        { key: "old", displayName: "古い", aliases: [], matchHints: [], status: "deprecated" },
      ],
      now: "2026-12-29T00:00:00.000Z",
    });
  }
  const sent: string[][] = [];
  const add = (
    title: string,
    body: string,
    labelKeys: string[],
    more: Partial<Parameters<typeof indexKnowledgeDocument>[0]> = {},
  ) =>
    indexKnowledgeDocument({
      tenantId: "t",
      homeId: "shop",
      title,
      body,
      labelKeys,
      source: { type: "wiki", externalId: title },
      repository: documents,
      generationRepository: generations,
      ...more,
    });
  const ask = (inquiryId: string, title: string, labelKeys: string[], homeId = "shop") =>
    inquiries.push({
      inquiryId,
      tenantId: "t",
      productIds: [homeId],
      title,
      body: "",
      labels: labelKeys.map((labelKey) => ({ labelId: labelKey, labelKey, confidence: 1 })),
      labelConfirmationStatus: "proposed",
      createdAt: "2026-12-29T01:00:00.000Z",
    } as unknown as InquiryRecord);
  const run = (more: Partial<Parameters<typeof recordLabelSuggestions>[0]> = {}) =>
    recordLabelSuggestions({
      suggestions,
      documents,
      generations,
      taxonomy,
      sourceOf: async () => null,
      embed: async (texts) => {
        sent.push(texts);
        return texts.map(vectorOf);
      },
      model: "m1",
      now: "2026-12-29T02:00:00.000Z",
      ...more,
    });
  return { documents, suggestions, taxonomy, inquiries, sent, add, ask, run };
}

test("notes the labels of close documents, once for each proposal", async () => {
  const { add, ask, run, suggestions, inquiries, sent } = await world();
  await add("再発行", "領収書を再発行する。", ["receipt", "old"]);
  await add("入れない", "ログインできないとき。", ["auth"]);
  ask("q1", "領収書をなくしました", ["auth"]);

  assert.deepEqual(await run(), { kind: "recorded", inquiries: 1, vectors: 2 });
  const [note] = suggestions.suggestions;
  assert.deepEqual(note?.proposed, ["auth"]);
  // The label it has, and the one no longer in use, are not suggested.
  assert.deepEqual(note?.candidates.map(({ labelKey }) => labelKey), ["receipt"]);
  assert.ok(note!.candidates[0]!.score > 0.9);
  // The names of the labels are part of the text.
  assert.ok(sent[0]?.some((text) => text.startsWith("領収書: 再発行")));

  const calls = sent.length;
  assert.deepEqual(await run(), { kind: "idle" });
  assert.equal(sent.length, calls);

  // Labels chosen again get a new note; the vectors are kept.
  inquiries[0]!.updatedAt = "2026-12-29T03:00:00.000Z";
  assert.deepEqual(await run(), { kind: "recorded", inquiries: 1, vectors: 0 });
  assert.equal(suggestions.suggestions.length, 2);
  inquiries[0]!.labelConfirmationStatus = "confirmed";
  inquiries[0]!.updatedAt = "2026-12-29T04:00:00.000Z";
  assert.deepEqual(await run(), { kind: "idle" });
});

test("a vector is made again when the text, a label name or the model changes", async () => {
  const { add, ask, run, inquiries, suggestions } = await world();
  await add("再発行", "領収書を再発行する。", ["receipt"]);
  await add("入れない", "ログインできないとき。", ["auth"]);
  ask("q1", "領収書", []);
  const again = async (at: string, more = {}) => {
    inquiries[0]!.updatedAt = at;
    const result = await run(more);
    return result.kind === "recorded" ? result.vectors : result.kind;
  };
  assert.equal(await again("2026-12-29T03:00:00.000Z"), 2);
  await add("再発行", "領収書は窓口で再発行する。", ["receipt"]);
  assert.equal(await again("2026-12-29T04:00:00.000Z"), 1);
  await add("入れない", "ログインできないとき。", ["auth", "receipt"]);
  assert.equal(await again("2026-12-29T05:00:00.000Z"), 1);
  assert.equal(await again("2026-12-29T06:00:00.000Z", { model: "m2" }), 2);
  assert.ok([...suggestions.vectors.values()].every(({ model }) => model === "m2"));
});

test("only documents the search may find now, and none of another product, are sent", async () => {
  const { add, ask, run, sent, suggestions, documents } = await world(["shop", "other"]);
  const file = (path: string) => `https://github.com/o/r/blob/main/${path}`;
  await add("許可あり", "配送の説明", ["auth"], {
    source: { type: "github", externalId: "a", url: file("docs/a.md") },
  });
  await add("許可なし", "配送の秘密", ["auth"], {
    source: { type: "github", externalId: "b", url: file("src/b.md") },
  });
  await add("別の製品", "配送の別製品", ["auth"], { homeId: "other" });
  await add("公式ページ", "配送の公式", [], {
    source: { type: "web", externalId: "c", url: "https://docs.github.com/c" },
  });
  await add("機密", `配送${"あ".repeat(500)}終わり`, ["auth"], { sensitivity: "confidential" });
  ask("q1", "配送", []);
  const sourceOf = async () => ({ repository: "o/r", paths: ["docs/"] });
  await run({ sourceOf });
  const text = sent.flat().join("\n");
  assert.match(text, /配送の説明/);
  assert.doesNotMatch(text, /秘密|別製品|公式|終わり/);
  assert.equal(suggestions.vectors.size, 2);

  // The permission ended: the vector goes, although the document is still there.
  ask("q2", "配送", []);
  await run({ sourceOf: async () => null });
  assert.equal(suggestions.vectors.size, 1);
  assert.equal(documents.documents.size, 5);
});

test("the approved reply to the same inquiry is not looked at", async () => {
  const { add, ask, run, suggestions } = await world();
  await add("前の回答", "領収書", ["receipt"], {
    source: { type: "backlog", externalId: "q1" },
  });
  ask("q1", "領収書", []);
  await run();
  assert.deepEqual(suggestions.suggestions[0]?.candidates, []);
});

test("many documents take several runs, and nothing is noted before all are ready", async () => {
  const { add, ask, run, suggestions } = await world();
  for (let n = 0; n < 60; n += 1) await add(`資料${n}`, "領収書", ["receipt"]);
  ask("q1", "領収書", []);
  assert.deepEqual(await run(), { kind: "preparing", vectors: 50 });
  assert.equal(suggestions.suggestions.length, 0);
  assert.deepEqual(await run(), { kind: "recorded", inquiries: 1, vectors: 10 });
});

test("a refused text is passed over; any other failure leaves the work for later", async () => {
  const { add, ask, run, suggestions } = await world();
  await add("だめな資料", "拒否", ["auth"]);
  await add("再発行", "領収書", ["receipt"]);
  ask("q1", "領収書", []);
  await assert.rejects(
    run({
      embed: async () => {
        throw new Error("azure openai http 429");
      },
    }),
  );
  assert.equal(suggestions.vectors.size + suggestions.suggestions.length, 0);

  let refused = 0;
  const embed = async (texts: string[]) => {
    if (texts.some((text) => text.includes("拒否"))) {
      refused += 1;
      throw new Error("azure openai safety filter refused the text (content_filter)");
    }
    return texts.map(vectorOf);
  };
  assert.equal((await run({ embed })).kind, "recorded");
  assert.deepEqual(
    suggestions.suggestions[0]?.candidates.map(({ labelKey }) => labelKey),
    ["receipt"],
  );
  const before = refused;
  ask("q2", "領収書", []);
  await run({ embed });
  assert.equal(refused, before);
});

const note = (
  inquiryId: string,
  proposed: string[],
  scores: Record<string, number>,
  createdAt = "2026-12-29T01:00:00.000Z",
): LabelSuggestionRecord => ({
  suggestionId: `${inquiryId}-${createdAt}`,
  inquiryId,
  tenantId: "t",
  homeId: "shop",
  model: "m1",
  proposed,
  candidates: Object.entries(scores).map(([labelKey, score]) => ({
    labelKey,
    score,
    documentId: "d",
  })),
  labelsAt: createdAt,
  createdAt,
});
const decided = (
  inquiryId: string,
  proposed: string[],
  confirmed: string[],
  createdAt = "2026-12-29T02:00:00.000Z",
) =>
  ({
    inquiryId,
    action: "labels.confirmed",
    detail: { revised: true, proposed, confirmed },
    createdAt,
  }) as unknown as AuditRecord;
const reply = (inquiryId: string, kind: "fact" | "missing") =>
  ({
    kind: "generated",
    recordedAt: "2026-12-29T03:00:00.000Z",
    draft: { inquiryId, segments: [{ kind }] },
  }) as unknown as AnswerDraftHistoryRecord;

test("counts what people added, and needless suggestions only where a reply lacked something", () => {
  const summary = summarizeLabelSuggestions({
    suggestions: [
      note("q1", ["a"], { b: 0.8, c: 0.6, d: 0.5 }),
      note("q2", ["a"], { b: 0.8 }),
      note("q3", ["a"], { b: 0.2 }),
      note("waiting", ["a"], { b: 0.9 }),
      // Made after the decision, so it could have known the answer.
      note("late", ["a"], { b: 0.9 }, "2026-12-29T05:00:00.000Z"),
      // Made for other labels than the person saw.
      note("changed", ["x"], { b: 0.9 }),
    ],
    audits: [
      decided("q1", ["a"], ["a", "b", "d"]),
      decided("q2", ["a"], ["a"]),
      decided("q3", ["a"], ["b"]),
      decided("late", ["a"], ["a", "b"]),
      decided("changed", ["a"], ["a", "b"]),
    ],
    history: [reply("q1", "missing"), reply("q2", "fact"), reply("q3", "missing")],
  });
  assert.deepEqual(summary, {
    confirmed: 3,
    added: 3,
    addedSuggested: 1,
    lackingReplies: 2,
    needless: 1,
    verdict: "waiting",
  });
});

test("judges only with 30 inquiries and 10 added labels", () => {
  const judge = (inquiries: number, added: number, right: number, extra: number) => {
    const ids = Array.from({ length: inquiries }, (_, n) => `q${n}`);
    return summarizeLabelSuggestions({
      suggestions: ids.map((id, n) =>
        note(id, ["a"], n < right ? { b: 0.9 } : n >= inquiries - extra ? { z: 0.9 } : {}),
      ),
      audits: ids.map((id, n) => decided(id, ["a"], n < added ? ["a", "b"] : ["a"])),
      history: ids.map((id) => reply(id, "missing")),
    }).verdict;
  };
  assert.equal(judge(29, 10, 10, 0), "waiting");
  assert.equal(judge(30, 9, 9, 0), "waiting");
  assert.equal(judge(30, 10, 5, 15), "passed");
  assert.equal(judge(30, 10, 4, 0), "failed");
  assert.equal(judge(30, 10, 5, 16), "failed");
});
