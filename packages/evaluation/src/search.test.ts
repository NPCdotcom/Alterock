import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadOfficialPages, loadProducts } from "./products.js";
import {
  addedBy,
  byWords,
  chanceBetween,
  chooseCutoff,
  loadSearchSets,
  MAX_ADDED,
  rowOf,
  searchAll,
  type Searched,
} from "./search.js";
import { moreByMeaning } from "./vectors.js";
import { runComparison } from "./run.js";

const products = loadProducts();
const sets = loadSearchSets(products);

test("the search questions name documents that exist, and 12 are of each kind", () => {
  const questions = sets.flatMap((set) => set.questions);
  assert.equal(new Set(questions.map(({ id }) => id)).size, 48);
  for (const kind of ["similar", "reworded", "plain", "none"]) {
    const ofKind = questions.filter((question) => question.kind === kind);
    assert.equal(ofKind.length, 12, kind);
    assert.equal(ofKind.filter(({ use }) => use === "check").length, 5, kind);
  }
  for (const set of sets) {
    const product = products.find(({ productId }) => productId === set.productId)!;
    const documents = [...product.documents, ...set.documents];
    const ids = documents.map(({ id }) => id);
    assert.equal(ids.length, 40);
    assert.equal(new Set(ids).size, ids.length);
    const labels = new Set(product.labels.map(({ key }) => key));
    for (const { id, right, labels: chosen } of set.questions) {
      assert.ok(right.every((one) => ids.includes(one)), id);
      assert.ok(chosen.every((key) => labels.has(key)), id);
    }
  }
});

test("labels alone miss every target question and find every plain one", async () => {
  const searched = await searchAll({
    products,
    sets,
    officialPages: loadOfficialPages(),
    ranker: byWords,
  });
  for (const { question, labels } of searched) {
    if (question.kind === "none") continue;
    assert.equal(
      question.right.some((id) => labels.includes(id)),
      question.kind === "plain",
      question.id,
    );
  }
});

const one = (
  kind: Searched["question"]["kind"],
  right: string[],
  labels: string[],
  scores: Record<string, number>,
): Searched => ({
  question: { id: "q", use: "tune", kind, labels: ["l"], title: "t", body: "b", right },
  labels,
  ranked: Object.entries(scores).map(([id, score]) => ({ id, score })),
});

test("adds only a few close documents that the labels did not find", () => {
  const searched = one("similar", ["e"], ["a"], { a: 0.9, b: 0.8, c: 0.7, d: 0.6, e: 0.5 });
  assert.deepEqual(addedBy(searched, 0.1), ["b", "c", "d"]);
  assert.equal(addedBy(searched, 0.1).length, MAX_ADDED);
  assert.deepEqual(addedBy(searched, 0.75), ["b"]);
  assert.equal(rowOf("", [searched], 0.1).both, 0);
  assert.equal(rowOf("", [searched], 0.1).unrelated, 3);
});

test("chooses the strictest cutoff that finds the most within the limit", () => {
  assert.equal(
    chooseCutoff([
      one("similar", ["a"], [], { a: 0.6, b: 0.2 }),
      one("none", [], [], { a: 0.3, b: 0.2 }),
    ]),
    0.6,
  );
  // Reaching d would add three unrelated documents.
  assert.equal(rowOf("", [one("none", [], [], { a: 0.5, b: 0.4 })], 0.4).labels, null);
});

test("a difference in one or two questions may be chance; in six it is not", () => {
  const side = (found: number) => ({
    cutoff: 0.5,
    searched: Array.from({ length: 12 }, (_, index) =>
      one("reworded", ["a"], [], { a: index < found ? 0.9 : 0.1 }),
    ),
  });
  assert.equal(chanceBetween(side(3), side(3)), 1);
  assert.ok(chanceBetween(side(3), side(5)) > 0.05);
  assert.ok(chanceBetween(side(3), side(9)) < 0.05);
});

test("measures vectors without asking the check questions, and never shows them", async () => {
  const sent: string[] = [];
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const { input } = JSON.parse(text) as { input: string[] };
    assert.match(request.url!, /\/deployments\/embed-test\/embeddings\?/);
    sent.push(...input);
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify({
        // Out of order on purpose.
        data: input
          .map((item, index) => ({ index, embedding: [item.length, 1, index] }))
          .reverse(),
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const run = (args: string[]) =>
    new Promise<{ code: number | null; output: string }>((resolve) => {
      const child = spawn(
        process.execPath,
        ["--import", "tsx", "src/search-cli.ts", "--vectors", ...args],
        {
          cwd: fileURLToPath(new URL("..", import.meta.url)),
          env: {
            ...process.env,
            AZURE_OPENAI_ENDPOINT: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
            AZURE_OPENAI_API_KEY: "test",
            AZURE_OPENAI_EMBEDDING_DEPLOYMENT: "embed-test",
          },
        },
      );
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("close", (code) => resolve({ code, output }));
    });
  try {
    const checks = sets.flatMap((set) =>
      set.questions.filter(({ use }) => use === "check"),
    );
    const tuned = await run([]);
    assert.equal(tuned.code, 0, tuned.output);
    assert.ok(checks.every(({ title }) => !sent.some((text) => text.startsWith(`${title}\n`))));

    const checked = await run(["--check"]);
    assert.equal(checked.code, 0, checked.output);
    assert.match(checked.output, /確認用の質問/);
    assert.ok(checks.every(({ id }) => !checked.output.includes(id)));
  } finally {
    server.close();
  }
});

test("only the side with vectors is given more documents, and as documents of the product", async () => {
  const product = products[0]!;
  const seen: Array<{ model: string; text: string }> = [];
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    seen.push({ model: request.url!, text });
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ choices: [{ message: { content: "{}" } }] }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const added: number[] = [];
  const question = product.questions.find(({ use }) => use === "tune")!;
  const target = sets[0]!.documents.find(({ labels }) => !labels.some((key) => question.labels.includes(key)))!;
  try {
    await runComparison({
      products: [
        {
          ...product,
          documents: [...product.documents, ...sets[0]!.documents],
          questions: [question],
        },
      ],
      officialPages: [],
      sides: {
        A: { lessons: [], deployment: "side-a" },
        B: {
          lessons: [],
          deployment: "side-b",
          // Close only to the one document.
          more: moreByMeaning(
            async (texts) =>
              texts.map((text) =>
                text.startsWith(target.title) || text.startsWith(question.title)
                  ? [1, 0]
                  : [0, 1],
              ),
            added,
          ),
        },
      },
      runs: 1,
      env: {
        INQUIRY_PIPELINE: "unified",
        AZURE_OPENAI_ENDPOINT: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        AZURE_OPENAI_API_KEY: "test",
      },
      retryWaitMs: 0,
    });
  } finally {
    server.close();
  }
  assert.ok(added.length > 0 && added.every((count) => count === 1));
  const given = (side: string) =>
    seen.filter(({ model, text }) => model.includes(side) && text.includes(target.body));
  assert.equal(given("side-a").length, 0);
  assert.ok(given("side-b").length > 0);
});
