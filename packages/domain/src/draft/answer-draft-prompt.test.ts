import assert from "node:assert/strict";
import test from "node:test";
import { buildDraftEvidence, checkedSegmentKind } from "./answer-draft-prompt.js";
import { draftHit } from "./draft-hit.fixture.js";

test("evidence refs resolve only to the documents that were shown", () => {
  const evidence = buildDraftEvidence([
    draftHit("doc-a", 1),
    draftHit("doc-hidden", 0.3),
    draftHit("doc-b", 0.5),
  ]);
  assert.equal(
    evidence.text,
    "[E1] title doc-a: body doc-a\n[E2] title doc-b: body doc-b",
  );
  assert.deepEqual(evidence.resolve(["[E2]", "e1", "E2", "E3", "doc-hidden"]), [
    "doc-b",
    "doc-a",
  ]);
  assert.deepEqual(evidence.resolve(undefined), []);
  assert.equal(buildDraftEvidence([]).text, "(none)");
});

test("a fact without a citation becomes an inference", () => {
  assert.equal(checkedSegmentKind("fact", []), "inference");
  assert.equal(checkedSegmentKind("fact", ["doc-a"]), "fact");
  assert.equal(checkedSegmentKind("missing", []), "missing");
});
