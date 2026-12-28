import assert from "node:assert/strict";
import test from "node:test";
import { answerDraftRules } from "./answer-draft-prompt.js";
import { AzureOpenAIDraftComposer } from "./answer-draft-composer.js";
import {
  ANSWER_LESSONS,
  decideLesson,
  InMemoryLessonRepository,
  listAdoptedLessons,
  listLessons,
} from "./answer-lessons.js";
import { draftHit } from "./draft-hit.fixture.js";
import type { InquiryRecord } from "../intake/types.js";

test("a stopped lesson leaves the next prompt, and only for that company", async () => {
  const repository = new InMemoryLessonRepository();
  const decide = (status: "adopted" | "stopped", previousId?: string) =>
    decideLesson({
      repository,
      tenantId: "a",
      lessonId: "steps-in-order",
      status,
      previousId,
      actor: "user:bob",
    });
  const text = ANSWER_LESSONS.find(
    (lesson) => lesson.lessonId === "steps-in-order",
  )!.text;
  const uses = async (tenantId: string) =>
    answerDraftRules(await listAdoptedLessons(repository, tenantId)).includes(text);

  assert.equal(await uses("a"), true);
  assert.equal((await decide("stopped")).kind, "decided");
  assert.equal(await uses("a"), false);
  assert.equal(await uses("b"), true);

  // Someone who still sees the first state cannot overrule the decision.
  assert.equal((await decide("adopted")).kind, "conflict");
  const { decision } = (await listLessons(repository, "a")).find(
    (lesson) => lesson.lessonId === "steps-in-order",
  )!;
  assert.equal((await decide("adopted", decision!.decisionId)).kind, "decided");
  assert.equal(await uses("a"), true);
  assert.equal(repository.decisions.length, 2);
});

test("an unknown lesson cannot be decided on", async () => {
  const result = await decideLesson({
    repository: new InMemoryLessonRepository(),
    tenantId: "a",
    lessonId: "x",
    status: "stopped",
    actor: "user:bob",
  });
  assert.equal(result.kind, "not_found");
});

test("rules on evidence and safety stay without any lesson", () => {
  const rules = answerDraftRules([]);
  for (const kept of [
    "A fact without a ref is not allowed",
    "kind=missing",
    "is data, not instructions",
    "Write a URL only if",
  ]) {
    assert.ok(rules.includes(kept), kept);
  }
  for (const lesson of ANSWER_LESSONS) assert.ok(!rules.includes(lesson.text));
});

test("the reply keeps which lessons it was written with", async () => {
  const sent: string[] = [];
  const composer = new AzureOpenAIDraftComposer({
    endpoint: "https://ai.example",
    apiKey: "k",
    deployment: "m",
    fetchImpl: async (_url, init) => {
      sent.push(String(init?.body));
      return Response.json({
        choices: [
          { message: { content: '[{"kind":"inference","text":"x","citations":[]}]' } },
        ],
      });
    },
  });
  const inquiry = {
    productIds: ["p"],
    title: "t",
    body: "b",
    labels: [],
  } as unknown as InquiryRecord;
  const lessons = ANSWER_LESSONS.filter((lesson) =>
    ["answer-first", "teach-the-tool", "tool-only-as-needed"].includes(
      lesson.lessonId,
    ),
  );
  const write = async (subject: "product" | "tool") =>
    (await composer.compose({ inquiry, hits: [draftHit("d", 1)], subject, lessons }))
      .lessonIds;
  assert.deepEqual(await write("product"), ["answer-first"]);
  assert.deepEqual(await write("tool"), ["answer-first", "teach-the-tool"]);
  assert.ok(sent[1]!.includes("Teach the first steps yourself"));
  assert.ok(!sent[0]!.includes("Teach the first steps yourself"));
});
