import assert from "node:assert/strict";
import test from "node:test";
import type { InquiryRecord } from "../intake/types.js";
import {
  lessonIdsOf,
  type AnswerDraftComposer,
  type ComposeAnswerDraftInput,
} from "./answer-draft-composer.js";
import { buildDraftEvidence, draftRequestLines } from "./answer-draft-prompt.js";
import { draftHit } from "./draft-hit.fixture.js";
import { createInquiryReader, withInquiryReading } from "./understand-inquiry.js";

const inquiry = {
  inquiryId: "inq-1",
  productIds: ["sikuttar"],
  title: "github難しい",
  body: "",
  labels: [],
} as unknown as InquiryRecord;
const guide = draftHit("clone", 1);
guide.document.source.type = "web";
const hits = [draftHit("login", 1), guide];

function reader(answer: unknown, seen: string[] = []) {
  return createInquiryReader({
    endpoint: "https://example.openai.azure.com",
    apiKey: "key",
    deployment: "mini",
    fetchImpl: async (_url, init) => {
      seen.push(String(init?.body));
      return Response.json({
        choices: [{ message: { content: JSON.stringify(answer) } }],
      });
    },
  });
}

function recordingComposer() {
  const inputs: ComposeAnswerDraftInput[] = [];
  const composer: AnswerDraftComposer = {
    mode: "azure_openai",
    async compose(input) {
      inputs.push(input);
      return { segments: [], composerMode: "azure_openai", promptVersion: "p@1" };
    },
  };
  return { composer, inputs };
}

test("the reply is written only from the evidence that helps", async () => {
  const { composer, inputs } = recordingComposer();
  const result = await withInquiryReading(
    composer,
    reader({ need: "GitHub の始め方を知りたい", subject: "tool", evidence: ["E1", "E2", "E9"] }),
  ).compose({ inquiry, hits });
  assert.deepEqual(
    inputs[0]!.hits.map((hit) => hit.document.documentId),
    ["clone"],
  );
  assert.equal(inputs[0]!.subject, "tool");
  assert.equal(inputs[0]!.need, "GitHub の始め方を知りたい");
  assert.equal(result.promptVersion, "p@1+read:tool");
});

test("too little information reaches the writer, and only its lessons say so", async () => {
  const lesson = {
    lessonId: "l",
    situation: "vague" as const,
    title: "t",
    text: "ASK FIRST",
  };
  const promptFor = async (vague: unknown, lessons = [lesson], asks = "failure") => {
    const { composer, inputs } = recordingComposer();
    const { promptVersion } = await withInquiryReading(
      composer,
      reader({ need: "n", subject: "product", asks, vague, evidence: [] }),
    ).compose({ inquiry, hits, lessons });
    const lines = draftRequestLines(inputs[0]!, buildDraftEvidence([])).join("\n");
    return {
      promptVersion,
      asks: lines.includes("ASK FIRST"),
      told: lines.includes("too little"),
      used: lessonIdsOf(inputs[0]!),
    };
  };
  assert.deepEqual(await promptFor(true), {
    promptVersion: "p@1+read:product+vague",
    asks: true,
    told: true,
    used: ["l"],
  });
  for (const other of [false, undefined, "true"]) {
    assert.deepEqual(await promptFor(other), {
      promptVersion: "p@1+read:product",
      asks: false,
      told: false,
      used: [],
    });
  }
  // A question is answered, or said to be missing from the evidence.
  assert.equal((await promptFor(true, [lesson], "question")).asks, false);
  // One such lesson is delivered, so it works without any setup.
  assert.deepEqual(
    lessonIdsOf({ inquiry, hits, vague: true }).filter(
      (id) => !lessonIdsOf({ inquiry, hits }).includes(id),
    ),
    ["ask-before-explaining"],
  );
  // Without such a lesson the prompt stays as it was.
  assert.equal((await promptFor(true, [])).told, false);
});

test("the product name counts as the product", async () => {
  const { subject, hits: picked } = await reader({
    need: "n",
    subject: "Sikuttar",
    evidence: ["E1"],
  })({ inquiry, hits, comments: [] });
  assert.equal(subject, "product");
  assert.equal(picked.length, 1);
});

test("reviewer comments are part of what is read", async () => {
  const seen: string[] = [];
  const { composer, inputs } = recordingComposer();
  const revision = { previousReply: "前の回答", comments: ["clone の手順を足す"] };
  await withInquiryReading(
    composer,
    reader({ need: "n", subject: "tool", evidence: [] }, seen),
  ).compose({ inquiry, hits, revision });
  assert.ok(seen[0]!.includes("clone の手順を足す"));
  assert.deepEqual(inputs[0]!.revision, revision);
});

test("an unusable reading falls back to all evidence", async () => {
  const { composer, inputs } = recordingComposer();
  const result = await withInquiryReading(
    composer,
    reader({ need: "", subject: "other", evidence: ["E1"] }),
  ).compose({ inquiry, hits });
  assert.equal(inputs[0]!.hits.length, 2);
  assert.equal(inputs[0]!.need, undefined);
  assert.equal(result.promptVersion, "p@1+read:failed");
});

test("the reply ends with the addresses of the pages it cites or names, once", async () => {
  const page = (id: string, type: "web" | "github" = "web") => {
    const hit = draftHit(id, 0);
    hit.matchedLabels = [];
    hit.document.title = id;
    hit.document.source = { type, url: `https://docs.github.com/${id}` };
    return hit;
  };
  const segment = (text: string, citationDocumentIds: string[] = []) => ({
    segmentId: text,
    kind: "fact" as const,
    text,
    citationDocumentIds,
  });
  const compose = (cited: string[], text = "回答") =>
    withInquiryReading(
      {
        mode: "azure_openai",
        compose: async () => ({
          segments: [segment(text, cited), segment("参考\n・古い一覧", ["other"])],
          composerMode: "azure_openai",
        }),
      },
      reader({ need: "n", subject: "tool", evidence: ["E1", "E2", "E3"] }),
    ).compose({ inquiry, hits: [draftHit("login", 1), page("clone"), page("other"), page("README.md", "github")] });
  assert.deepEqual(
    (await compose(["login", "clone"])).segments.map(({ text }) => text),
    ["回答", "参考\n・clone\nhttps://docs.github.com/clone"],
  );
  assert.deepEqual(
    (await compose(["login"])).segments.map(({ text }) => text),
    ["回答"],
  );
  assert.deepEqual(
    (await compose([], "「other」と README.md を読んでください")).segments[1]?.text,
    "参考\n・other\nhttps://docs.github.com/other",
  );
});
