import assert from "node:assert/strict";
import test from "node:test";
import {
  ANSWER_LESSONS,
  indexKnowledgeDocument,
  InMemoryAnswerDraftRepository,
  InMemoryKnowledgeDocumentRepository,
  InMemoryKnowledgeGenerationRepository,
  InMemoryLessonRepository,
  type AnswerDraftHistoryRecord,
  type AnswerDraftRecord,
  type InquiryRecord,
} from "@alterock/domain";
import {
  handleAddLesson,
  handleDecideLesson,
  handleExportLessons,
  handleImportLessons,
  handleLessonTrial,
  handleListLessons,
  handleOperationSummary,
  handleProposeLessons,
  handleRecordLessonTest,
  type OperationDeps,
} from "./lesson-handler.js";

/** One for every place where text of a product is kept. */
const MARKS = [
  "ZQNAME", "ZQREPO", "ZQTITLE", "ZQBODY", "ZQDOC", "ZQDRAFT", "ZQEDIT",
  "ZQNOTE", "ZQCOMMENT", "ZQACTOR", "ZQLABEL", "ZQKEY",
];
const marked = (text: string) => MARKS.filter((mark) => text.includes(mark));

const products = ["alpha", "beta", "gone"].map((productId) => ({
  productId,
  tenantId: "t",
  displayName: `ZQNAME ${productId}`,
  githubRepository: `owner/ZQREPO-${productId}`,
  status: productId === "gone" ? ("disabled" as const) : ("active" as const),
}));

async function company(problemsIn: string[], model = "m1") {
  const drafts = new InMemoryAnswerDraftRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const inquiries: InquiryRecord[] = [];
  for (const [n, productId] of problemsIn.entries()) {
    const inquiryId = `i${n}`;
    inquiries.push({
      inquiryId,
      tenantId: "t",
      projectKey: "ZQKEY",
      issueKey: `ZQKEY-${n}`,
      productIds: [productId],
      githubTarget: { provider: "github", repository: `owner/ZQREPO-${productId}` },
      title: "ZQTITLE",
      body: "ZQBODY 夜間の一括送信で番号が二重に登録されてしまいます",
    } as InquiryRecord);
    const written: AnswerDraftRecord = {
      draftId: `d${n}`,
      inquiryId,
      tenantId: "t",
      status: "draft",
      title: "ZQTITLE",
      segments: [
        { segmentId: "s", kind: "inference", text: "ZQDRAFT", citationDocumentIds: [] },
      ],
      searchCriteriaLabelKeys: ["ZQLABEL"],
      createdBy: "ZQACTOR",
      updatedBy: "ZQACTOR",
      composerMode: "azure_openai",
      promptVersion: "p+pipeline:unified+read:product",
      lessonIds: ["answer-first"],
      createdAt: "2026-12-28T01:00:00.000Z",
      updatedAt: "2026-12-28T01:00:00.000Z",
    };
    const declined: AnswerDraftRecord = {
      ...written,
      status: "rejected",
      decisionReason: "should_ask",
      decisionNote: "ZQNOTE",
      segments: [{ ...written.segments[0]!, text: "ZQEDIT まったく別の文" }],
    };
    const record = (
      kind: AnswerDraftHistoryRecord["kind"],
      draft: AnswerDraftRecord,
      hour: number,
    ) => ({
      recordId: `${kind}${n}`,
      kind,
      draft,
      actor: "ZQACTOR",
      recordedAt: `2026-12-28T0${hour}:00:00.000Z`,
    });
    await drafts.createDraft(declined, [
      record("generated", written, 1),
      record("decided", declined, 3),
    ]);
    await drafts.addReviewComment({
      commentId: `c${n}`,
      inquiryId,
      draftId: `d${n}`,
      tenantId: "t",
      actor: "ZQACTOR",
      verdict: "needs_fix",
      reason: "lacking_material",
      body: "ZQCOMMENT",
      createdAt: "2026-12-28T02:00:00.000Z",
    });
  }
  for (const { productId } of products) {
    await indexKnowledgeDocument({
      tenantId: "t",
      homeId: productId,
      title: "ZQDOC",
      body: "ZQDOC 倉庫の締め時刻は毎日十八時三十分です。設定名は CUTOFF_TIME",
      labelKeys: ["ZQLABEL"],
      source: { type: "manual", externalId: `ZQDOC-${productId}` },
      repository: documents,
      generationRepository: generations,
    });
  }
  const deps: OperationDeps = {
    lessons: new InMemoryLessonRepository(),
    defaultTenantId: "t",
    model,
    catalog: {
      getCatalog: async () => ({
        catalogId: "c",
        tenants: [
          { tenantId: "t", displayName: "T", kind: "production", status: "active" },
        ],
        products,
        backlogProjectAllows: [],
        connectorCredentialRefs: [],
        createdAt: "2026-12-28T00:00:00.000Z",
      }),
    },
    inquiries: { listInquiries: async () => inquiries },
    drafts,
    documents,
    generations,
  };
  return deps;
}

function aiAnswering(lessons: unknown[]) {
  const sent: string[] = [];
  return {
    sent,
    ai: {
      endpoint: "https://ai.example",
      apiKey: "k",
      deployment: "m1",
      fetchImpl: (async (_url: unknown, init?: RequestInit) => {
        sent.push(String(init?.body));
        return Response.json({
          choices: [{ message: { content: JSON.stringify({ lessons }) } }],
        });
      }) as typeof fetch,
    },
  };
}

const lesson = {
  situation: "product",
  title: "先に状況を聞く",
  text: "Ask for the exact error text before you name a cause.",
};

async function resultFor(
  deps: OperationDeps,
  lessonId: string,
  change: Record<string, unknown> = {},
) {
  const trial = await handleLessonTrial(lessonId, deps);
  return {
    runs: 3,
    complete: true,
    deployment: { A: "m1", B: "m1" },
    lessons: trial.body,
    comparison: {
      verdict: "better",
      target: { questions: 28, points: { A: 90, B: 95 } },
    },
    ...change,
  };
}

const find = async (deps: OperationDeps, title: string) =>
  (await handleListLessons(deps)).body.lessons.find((item) => item.title === title);

test("nothing of a product reaches the AI, the counts or the exported file", async () => {
  const deps = await company(["alpha", "alpha", "beta"]);
  const summary = await handleOperationSummary(deps);
  assert.deepEqual(summary.body.patterns.map((item) => [item.problem, item.inquiries]).sort(), [
    ["rewritten", 3],
    ["should_ask", 3],
  ]);
  assert.deepEqual(summary.body.lessons, [
    { lessonId: "answer-first", approved: 0, rejected: 3 },
  ]);

  const { ai, sent } = aiAnswering([lesson, { ...lesson, text: "Use ZQDOC." }]);
  const proposed = await handleProposeLessons("user:a", { ...deps, ai });
  assert.equal(proposed.status, 200);
  assert.ok("added" in proposed.body);
  assert.equal(proposed.body.added, 1);
  assert.equal(proposed.body.refused.length, 1);
  assert.equal(sent.length, 1);

  const { lessonId } = (await find(deps, lesson.title))!;
  await handleRecordLessonTest(lessonId, await resultFor(deps, lessonId), deps);
  await handleDecideLesson(lessonId, { status: "adopted" }, "ZQACTOR", deps);
  const file = await handleExportLessons(deps);
  assert.equal(file.status, 200);
  assert.ok("lessons" in file.body && file.body.lessons.length === 1);

  for (const text of [JSON.stringify(summary.body), ...sent, JSON.stringify(file.body)]) {
    assert.deepEqual(marked(text), []);
    assert.ok(!/alpha|beta|user:a/.test(text), text);
  }
});

test("what only one product shows is not a pattern, nor what a dropped product shows", async () => {
  for (const problemsIn of [["alpha", "alpha", "alpha"], ["alpha", "beta"], ["alpha", "gone", "gone"]]) {
    const deps = await company(problemsIn);
    assert.deepEqual((await handleOperationSummary(deps)).body.patterns, []);
    const { ai, sent } = aiAnswering([lesson]);
    assert.equal((await handleProposeLessons("user:a", { ...deps, ai })).status, 422);
    assert.deepEqual(sent, []);
  }
});

test("a person cannot bring product data into a lesson", async () => {
  const deps = await company(["alpha"]);
  for (const [text, found] of [
    ["For ZQNAME alpha, ask first.", "alpha"],
    ["See https://example.com/a first.", "https://example.com/a"],
    ["Write to a.b@example.com.", "a.b@example.com"],
    ["Check CUTOFF_TIME first.", "CUTOFF_TIME"],
    ["倉庫の締め時刻は毎日十八時三十分と伝える", "倉庫の締め時刻は毎日十八時三十分"],
    ["夜間の一括送信で番号が二重に登録される場合は聞く", "夜間の一括送信で番号が二重に登録され"],
  ] as const) {
    const result = await handleAddLesson({ ...lesson, text }, "user:a", deps);
    assert.equal(result.status, 422, text);
    assert.ok("message" in result.body && result.body.message.includes(found), text);
  }
  assert.equal((await handleAddLesson(lesson, "user:a", deps)).status, 200);
  assert.equal((await handleAddLesson(lesson, "user:a", deps)).status, 409);
});

test("a lesson is used only after a test against the lessons in use now", async () => {
  const deps = await company(["alpha"]);
  await handleAddLesson(lesson, "user:a", deps);
  const { lessonId } = (await find(deps, lesson.title))!;
  const adopt = async (previousDecisionId?: string) =>
    (
      await handleDecideLesson(
        lessonId,
        { status: "adopted", previousDecisionId },
        "user:b",
        deps,
      )
    ).status;
  assert.equal(await adopt(), 422);

  const good = await resultFor(deps, lessonId);
  const other = { ...good.lessons, B: ANSWER_LESSONS };
  for (const change of [
    { runs: 2 },
    { complete: false },
    { deployment: { A: "m1", B: "m2" } },
    { lessons: other },
    { comparison: { ...good.comparison, verdict: "no_difference" } },
  ]) {
    const result = await handleRecordLessonTest(lessonId, { ...good, ...change }, deps);
    assert.equal(result.status, 422, JSON.stringify(Object.keys(change)));
  }
  assert.equal((await handleRecordLessonTest(lessonId, null, deps)).status, 400);
  assert.equal(await adopt(), 422);

  assert.equal((await handleRecordLessonTest(lessonId, good, deps)).status, 200);
  // The model or another lesson changed: the test says nothing about now.
  assert.equal(
    (await handleDecideLesson(lessonId, { status: "adopted" }, "user:b", { ...deps, model: "m2" })).status,
    422,
  );
  await handleDecideLesson("answer-first", { status: "stopped" }, "user:b", deps);
  assert.equal((await find(deps, lesson.title))!.added!.test!.current, false);
  assert.equal(await adopt(), 422);

  const again = await resultFor(deps, lessonId);
  assert.equal((await handleRecordLessonTest(lessonId, again, deps)).status, 200);
  assert.equal(await adopt(), 200);
  assert.equal((await find(deps, lesson.title))!.status, "adopted");
});

test("lessons handed on start as candidates and have to be tested again", async () => {
  const from = await company(["alpha"]);
  await handleAddLesson(lesson, "user:a", from);
  const { lessonId } = (await find(from, lesson.title))!;
  await handleRecordLessonTest(lessonId, await resultFor(from, lessonId), from);
  await handleDecideLesson(lessonId, { status: "adopted" }, "user:b", from);
  const { body: file } = await handleExportLessons(from);

  const to = await company(["alpha"]);
  const taken = await handleImportLessons(file, "user:c", to);
  assert.ok("added" in taken.body && taken.body.added === 1);
  const imported = (await find(to, lesson.title))!;
  assert.equal(imported.status, "candidate");
  assert.equal(imported.added!.test, undefined);
  assert.equal(
    (await handleDecideLesson(lessonId, { status: "adopted" }, "user:c", to)).status,
    422,
  );
  const twice = await handleImportLessons(file, "user:c", to);
  assert.ok("known" in twice.body && twice.body.known === 1);
  assert.equal((await handleImportLessons({ lessons: [] }, "user:c", to)).status, 400);
});

test("one reply is written with five added lessons at most", async () => {
  const deps = await company(["alpha"]);
  const statuses: number[] = [];
  for (let n = 0; n < 7; n += 1) {
    const title = `候補${"abcdefg"[n]}`;
    const situation = n === 6 ? "tool" : "product";
    await handleAddLesson({ situation, title, text: `Rule ${"abcdefg"[n]}.` }, "user:a", deps);
    const { lessonId } = (await find(deps, title))!;
    await handleRecordLessonTest(lessonId, await resultFor(deps, lessonId), deps);
    statuses.push(
      (await handleDecideLesson(lessonId, { status: "adopted" }, "user:b", deps)).status,
    );
  }
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 422, 200]);
});
