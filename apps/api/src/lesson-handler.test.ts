import assert from "node:assert/strict";
import test from "node:test";
import {
  indexKnowledgeDocument,
  InMemoryKnowledgeDocumentRepository,
  InMemoryKnowledgeGenerationRepository,
  InMemoryLessonRepository,
  OFFICIAL_TOOLS,
} from "@alterock/domain";
import {
  handleDecideLesson,
  handleListLessons,
  handleListProductTools,
} from "./lesson-handler.js";

test("a lesson is stopped by name, and an old screen is refused", async () => {
  const deps = { lessons: new InMemoryLessonRepository(), defaultTenantId: "t" };
  const stop = (id: string, body: unknown = { status: "stopped" }) =>
    handleDecideLesson(id, body, "user:bob", deps);
  assert.equal((await stop("answer-first")).status, 200);
  assert.equal((await stop("answer-first")).status, 409);
  assert.equal((await stop("nothing")).status, 404);
  assert.equal((await stop("answer-first", { status: "x" })).status, 400);
  const { lessons } = (await handleListLessons(deps)).body;
  assert.deepEqual(
    lessons.filter((item) => item.status === "stopped").map((item) => [
      item.lessonId,
      item.decision?.actor,
    ]),
    [["answer-first", "user:bob"]],
  );
});

test("tools are listed without access to files, with what is registered", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const page = OFFICIAL_TOOLS[0]!.pages[0]!;
  await indexKnowledgeDocument({
    tenantId: "t",
    homeId: "_company",
    title: page.title,
    body: "x",
    labelKeys: [],
    // The site added a query while redirecting.
    source: { type: "web", externalId: "x", url: `${page.url}?view=1` },
    repository: documents,
    generationRepository: generations,
  });
  const fail = async () => assert.fail("must not read");
  const { body } = await handleListProductTools(
    { homeId: "p" },
    {
      documents,
      generations,
      defaultTenantId: "t",
      sourceOf: async () => null,
      files: { latestCommit: fail, listFiles: fail, readFile: fail },
    },
  );
  assert.equal(body.search, "not_allowed");
  assert.equal(body.tools.length, OFFICIAL_TOOLS.length);
  assert.deepEqual(
    body.tools.flatMap((tool) =>
      tool.pages.filter((item) => item.registered).map((item) => item.url),
    ),
    [page.url],
  );
});
