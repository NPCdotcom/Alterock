import assert from "node:assert/strict";
import test from "node:test";
import { checkLabelDocument } from "./check-label-document.js";
import { filterSourcePaths, primaryLabelKey } from "./collect-label-materials.js";
import { draftLabelDocument } from "./draft-label-document.js";
import type { LabelDocumentWriter, ProductSourceReader } from "./types.js";

const label = { key: "area.auth", displayName: "認証" };
const labeled = (labelKey: string, confidence: number) =>
  ({ labelKey, confidence }) as never;
const questions = ["Q1", "Q2"].map((ref) => ({
  ref,
  inquiryId: ref,
  title: ref,
  body: "",
}));
const materials = [
  { ref: "F1", kind: "file" as const, title: "a.ts", text: "const maxAge =\n    600; // seconds" },
];
const statement = (text: string, ref: string, quote: string) => ({
  text,
  citations: [{ ref, quote }],
});
const check = (statements: unknown[], extra: object = {}) =>
  checkLabelDocument({
    raw: { sections: [{ heading: "h", statements, questionRefs: ["Q1", "Q9"], ...extra }] },
    label,
    questions,
    materials,
  });

test("a real quote passes even when lines are wrapped differently", () => {
  const draft = check([statement("600秒で切れます。`maxAge` で決まります。", "F1", "const maxAge = 600;")]);
  assert.deepEqual(draft.sections[0]!.problems, []);
  assert.deepEqual(draft.sections[0]!.questionRefs, ["Q1"]);
  assert.deepEqual(draft.unanswered, [
    { questionRef: "Q2", missing: "下書きで扱われていません" },
  ]);
});

test("a Japanese quote may run over a line break, but not skip words", () => {
  const problems = (quote: string) =>
    checkLabelDocument({
      raw: {
        sections: [
          { heading: "h", statements: [statement("a", "R1", quote)], questionRefs: ["Q1"] },
        ],
      },
      label,
      questions,
      materials: [
        { ref: "R1", kind: "received", title: "m", text: "CSV は設定から出す。\n上限は 500 件。" },
      ],
    }).sections[0]!.problems.length;
  assert.equal(problems("設定から出す。上限は 500 件。"), 0);
  assert.equal(problems("CSV は設定から。上限は 500 件。"), 1);
  assert.equal(problems("設定から出す。上限は 5 00 件。"), 1);
});

test("invented quotes, refs, code names and missing citations are reported", () => {
  const cases: Array<[unknown, RegExp]> = [
    [statement("a", "F1", "const maxAge = 900;"), /一致しません/],
    [statement("a", "F1", "const maxAge = ... // seconds"), /一致しません/],
    [statement("a", "Q1", "const maxAge = 600;"), /材料にありません/],
    [statement("a", "F1", "600"), /短すぎます/],
    [statement("`minAge` を変えます", "F1", "const maxAge = 600;"), /minAge/],
    [{ text: "a", citations: [] }, /根拠がありません/],
    [statement("あ".repeat(1001), "F1", "const maxAge = 600;"), /1000文字/],
  ];
  for (const [item, expected] of cases) {
    const { problems } = check([item]).sections[0]!;
    assert.equal(problems.length, 1);
    assert.match(problems[0]!, expected);
  }
});

test("a section that only says nothing was found is left to the unanswered list", () => {
  const draft = checkLabelDocument({
    raw: {
      sections: [{ heading: "h", statements: [{ text: "情報がありません" }], questionRefs: ["Q1"] }],
      unanswered: [{ questionRef: "Q1", missing: "手順" }],
    },
    label,
    questions,
    materials,
  });
  assert.deepEqual(draft.sections, []);
  assert.equal(draft.unanswered.length, 2);
});

test("an empty or broken answer is an error, not an empty document", () => {
  for (const raw of [null, {}, { sections: "x" }, { sections: [{ heading: "h" }] }]) {
    assert.throws(() => checkLabelDocument({ raw, label, questions, materials }));
  }
});

test("only registered files are readable, without tests, locks and secrets", () => {
  const paths = [
    "src/a.ts",
    "src/blockUser.ts",
    "src/a.test.ts",
    "src/.env",
    "src/.dev.vars",
    "src/.dev.vars.example",
    "src/pnpm-lock.yaml",
    "srcx/b.ts",
    "README.md",
    "docs/README.md",
  ];
  assert.deepEqual(filterSourcePaths(paths, ["src/", "README.md"]), [
    "src/a.ts",
    "src/blockUser.ts",
    "src/.dev.vars.example",
    "README.md",
  ]);
});

test("the most confident label decides which document a question belongs to", () => {
  assert.equal(primaryLabelKey([labeled("a", 0.6), labeled("b", 0.9)]), "b");
  assert.equal(primaryLabelKey([]), null);
});

test("a draft uses its own questions, checked answers and picked files only", async () => {
  const read: string[] = [];
  const reader: ProductSourceReader = {
    latestCommit: async () => "c1",
    listFiles: async () => [
      { path: "src/auth.ts", size: 1 },
      { path: "secret/key.ts", size: 1 },
    ],
    readFile: async ({ path }) => {
      read.push(path);
      return { text: "login uses GitHub OAuth", url: `https://example.test/${path}` };
    },
  };
  let written: Parameters<LabelDocumentWriter["write"]>[0] | undefined;
  const writer: LabelDocumentWriter = {
    model: "m",
    promptVersion: "p@1",
    selectFiles: async () => ["src/auth.ts", "secret/key.ts", "src/auth.ts"],
    write: async (input) => {
      written = input;
      return {
        title: "認証",
        sections: [
          {
            heading: "ログイン",
            statements: [statement("GitHub を使います。", "F1", "login uses GitHub OAuth")],
            questionRefs: ["Q1"],
          },
        ],
      };
    },
  };
  const inquiry = (inquiryId: string, labels: never[]) => ({
    inquiryId,
    title: inquiryId,
    body: "",
    labels,
  });
  const input = {
    label,
    inquiries: [
      inquiry("mine", [labeled("area.auth", 0.9)]),
      inquiry("other", [labeled("area.auth", 0.5), labeled("feature.tags", 0.9)]),
      inquiry("held", [labeled("area.auth", 0.9)]),
    ],
    answers: new Map([
      ["mine", "answer"],
      ["held", "hidden"],
    ]),
    excludedInquiryIds: ["held"],
    source: { config: { repository: "o/r", commit: "c1", include: ["src/"] }, reader },
    writer,
  };
  const result = await draftLabelDocument(input);
  assert.equal(result.kind, "drafted");
  assert.deepEqual(read, ["src/auth.ts"]);
  assert.deepEqual(written?.questions.map((item) => item.inquiryId), ["mine"]);
  assert.deepEqual(written?.materials.map((item) => [item.ref, item.text]), [
    ["A1", "answer"],
    ["F1", "login uses GitHub OAuth"],
  ]);
  assert.ok(result.kind === "drafted");
  assert.deepEqual(result.draft.sections[0]!.problems, []);
  assert.deepEqual(result.materials.notes, ["secret/key.ts: not in the registered files"]);
  const again = await draftLabelDocument(input);
  assert.ok(again.kind === "drafted");
  assert.equal(again.inputHash, result.inputHash);

  const general = await draftLabelDocument({
    ...input,
    label: { key: "topic.general", displayName: "一般" },
  });
  assert.equal(general.kind, "rejected");
});
