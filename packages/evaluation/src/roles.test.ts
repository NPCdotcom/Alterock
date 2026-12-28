import assert from "node:assert/strict";
import test from "node:test";
import { loadOfficialPages, loadProducts } from "./products.js";
import {
  askAll,
  chooseSuggestionCutoff,
  findAfterSuggestion,
  findByLabels,
  roleRows,
  suggestLabels,
  type Asked,
} from "./roles.js";
import { byWords, loadSearchSets, searchAll } from "./search.js";

const products = loadProducts();
const sets = loadSearchSets(products);

test("in the order of today, finds what the live search finds", async () => {
  const asked = await askAll({ products, sets, ranker: byWords });
  const searched = await searchAll({
    products,
    sets,
    officialPages: loadOfficialPages(),
    ranker: byWords,
  });
  asked.forEach((one, index) =>
    assert.deepEqual(
      findByLabels(one, one.question.labels, "title"),
      searched[index]!.labels,
      one.question.id,
    ),
  );
  const rows = roleRows(asked, 1);
  assert.deepEqual(rows.map(({ questions }) => questions), [9, 15, 12, 12, 48]);
});

const document = (id: string, ...labels: string[]) => ({
  id,
  type: "manual" as const,
  title: id,
  labels,
  body: id,
});
const ask = (
  labels: string[],
  right: string[],
  documents: Asked["documents"],
  scores: Record<string, number>,
): Asked => ({
  question: {
    id: "q",
    use: "tune",
    kind: right.length > 0 ? "similar" : "none",
    labels,
    title: "t",
    body: "b",
    right,
  },
  documents,
  closeness: new Map(documents.map(({ id }) => [id, scores[id] ?? 0])),
});

test("closeness orders within the labels, and never brings in another document", () => {
  const many = Array.from({ length: 25 }, (_, index) =>
    document(`d${String(index).padStart(2, "0")}`, "x"),
  );
  const one = ask(["x"], ["d24"], [...many, document("far", "y")], { d24: 0.5, far: 0.9 });
  assert.ok(!findByLabels(one, ["x"], "title").includes("d24"));
  const found = findByLabels(one, ["x"], "closeness");
  assert.equal(found[0], "d24");
  assert.equal(found.length, 20);
  assert.ok(!found.includes("far"));
});

test("a suggestion changes what is found only when a person takes it", () => {
  const documents = [document("a", "x"), document("b", "y"), document("c", "z"), document("d", "w")];
  const one = ask(["x"], ["b"], documents, { a: 0.9, b: 0.6, c: 0.7, d: 0.5 });
  assert.deepEqual(suggestLabels(one, 0.4), ["z", "y"]);
  assert.deepEqual(suggestLabels(one, 0.65), ["z"]);
  assert.deepEqual(findAfterSuggestion(one, 0.4).sort(), ["a", "b"]);
  assert.deepEqual(findAfterSuggestion(one, 0.65), ["a"]);
  // z was asked in vain; y was right.
  assert.equal(roleRows([one], 0.4).at(-1)!.needless, 1);
  assert.equal(chooseSuggestionCutoff([one]), 0.6);
});
