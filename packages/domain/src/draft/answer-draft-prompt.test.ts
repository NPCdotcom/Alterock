import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDraftEvidence,
  checkedSegmentKind,
  withoutUnknownUrls,
} from "./answer-draft-prompt.js";
import { draftHit } from "./draft-hit.fixture.js";

test("evidence shows every hit, and refs resolve only to those", () => {
  const evidence = buildDraftEvidence([
    draftHit("doc-a", 1),
    draftHit("doc-b", 1 / 3),
  ]);
  assert.equal(
    evidence.text,
    "[E1] title doc-a: body doc-a\n[E2] title doc-b: body doc-b",
  );
  assert.deepEqual(evidence.resolve(["[E2]", "e1", "E2", "E3", "doc-a"]), [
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

test("addresses the model was not given are removed", () => {
  const given = "[E1] 手順: https://docs.github.com/ja/clone を見る";
  assert.equal(
    withoutUnknownUrls(
      "公式文書（https://docs.github.com/ja/clone）と本（https://git-scm.com/book）を参照。",
      given,
    ),
    "公式文書（https://docs.github.com/ja/clone）と本を参照。",
  );
  assert.equal(withoutUnknownUrls("https://example.com/a を参照。", given), " を参照。");
});
