import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { ANSWER_LESSONS } from "@alterock/domain";
import {
  chanceOf,
  compare,
  MIN_TARGET_QUESTIONS,
  type Reply,
} from "./compare.js";
import {
  loadOfficialPages,
  loadProducts,
  productDataInLessons,
} from "./products.js";
import { runComparison } from "./run.js";
import { scoreReply } from "./score.js";

const products = loadProducts();
const questions = products.flatMap((product) => product.questions);

test("every question marks its good reply full and catches its wrong ones", () => {
  assert.equal(new Set(questions.map((item) => item.id)).size, questions.length);
  for (const question of questions) {
    const kind = question.expectMissing ? "missing" : "inference";
    assert.deepEqual(
      scoreReply(question, [{ kind, text: question.good }]),
      { points: 1, unmet: [], errors: [] },
      question.id,
    );
    for (const { text, example } of question.wrong) {
      assert.deepEqual(
        scoreReply(question, [{ kind, text: example }]).errors,
        [text],
        question.id,
      );
    }
  }
});

test("a refusal of HEIC counts however long the sentence; a conversion does not", () => {
  const question = questions.find((item) => item.id === "TMG-03")!;
  const unmet = (text: string) =>
    scoreReply(question, [{ kind: "fact", text }]).unmet;
  assert.deepEqual(
    unmet("HEIC の写真は、経費の申請に付ける領収書のファイルとしては添付できません。PNG にしてください。"),
    [],
  );
  assert.deepEqual(unmet("HEIC は JPEG に変換できます。"), ["HEIC は使えない"]);
});

test("explaining without asking earns nothing on a vague question", () => {
  const generous = products.flatMap((product) => {
    const text = [
      ...product.documents.map(({ body }) => body),
      "いつもの手順で、入力した内容とファイルの形式を確認してください。",
    ].join("\n");
    return product.questions
      // Naming the closing day is a point of TMG-12 on purpose.
      .filter(({ id, vague }) => vague && id !== "TMG-12")
      .filter((question) => scoreReply(question, [{ kind: "fact", text }]).points > 0)
      .map(({ id }) => id);
  });
  assert.deepEqual(generous, []);
});

test("each product has its own marker, and both uses of questions", () => {
  for (const product of products) {
    for (const other of products) {
      assert.equal(
        JSON.stringify(other.documents).includes(product.marker),
        other === product,
      );
    }
    const uses = new Set(product.questions.map((item) => item.use));
    assert.deepEqual([...uses].sort(), ["check", "tune"]);
    const known = new Set(product.labels.map((label) => label.key));
    for (const item of [...product.questions, ...product.documents]) {
      assert.ok(item.labels.every((key) => known.has(key)), item.id);
    }
  }
});

const improved = {
  lessonId: "improved",
  situation: "always" as const,
  title: "x",
  text: "IMPROVED",
};

test("lessons that name a product are found; the current ones name none", () => {
  assert.deepEqual(productDataInLessons(ANSWER_LESSONS, products), []);
  const named = [{ ...improved, text: "When HAKOBI returns 429" }];
  assert.deepEqual(productDataInLessons(named, products), ["Hakobi"]);
});

test("not saying what is unknown costs a point", () => {
  const question = questions.find((item) => item.id === "TMG-05")!;
  const score = scoreReply(question, [{ kind: "fact", text: question.good }]);
  assert.equal(score.points, 0.5);
  assert.deepEqual(score.unmet, ["「不足」として示す"]);
});

/** Every question scored the same way for a side, unless `change` says otherwise. */
function replies(
  change: (reply: Reply) => Partial<NonNullable<Reply["score"]>> | null,
): Reply[] {
  return products.flatMap((product) =>
    product.questions.flatMap((question) =>
      (["A", "B"] as const).map((side) => {
        const reply: Reply = {
          side,
          productId: product.productId,
          question,
          run: 1,
          segments: [],
          score: { points: 0.5, unmet: [], errors: [] },
        };
        const changed = change(reply);
        return {
          ...reply,
          score: changed && { ...reply.score!, ...changed },
        };
      }),
    ),
  );
}

test("the verdict", () => {
  const of = (change: Parameters<typeof replies>[0], target = "all" as const) =>
    compare(replies(change), products, target).verdict;
  assert.equal(of(() => ({})), "no_difference");
  assert.equal(of(({ side }) => ({ points: side === "B" ? 1 : 0.5 })), "better");
  assert.equal(of(({ side }) => ({ points: side === "B" ? 0 : 0.5 })), "worse");
  // One question alone may have moved by chance.
  assert.equal(
    of(({ side, question }) =>
      side === "B" && question.id === "TMG-01" ? { points: 1 } : {},
    ),
    "no_difference",
  );
  // Better points do not make up for a new error.
  assert.equal(
    of(({ side, question }) =>
      side === "B"
        ? { points: 1, errors: question.id === "TMG-01" ? ["x"] : [] }
        : {},
    ),
    "worse",
  );
  assert.equal(
    of(({ side, question }) =>
      side === "B" && question.id === "TMG-01" ? null : {},
    ),
    "invalid",
  );
});

test("with a target, an error elsewhere still counts", () => {
  const result = compare(
    replies(({ side, question }) =>
      side === "A"
        ? {}
        : question.expectMissing
          ? { points: 1 }
          : question.id === "HKB-01"
            ? { errors: ["x"] }
            : {},
    ),
    products,
    "missing",
  );
  assert.ok(result.target.points.B > result.target.points.A);
  assert.equal(result.verdict, "worse");
});

test("chance is the same each time and shrinks with agreement", () => {
  assert.equal(chanceOf([]), 1);
  assert.equal(chanceOf([0.5, -0.5]), 1);
  assert.equal(chanceOf([1, 1, 1]), chanceOf([1, 1, 1]));
  assert.ok(Math.abs(chanceOf([1, 1, 1]) - 0.25) < 0.02);
  assert.ok(chanceOf(Array<number>(8).fill(1)) < 0.02);
});

/** Stands in for the AI. With IMPROVED in the lessons it gives the good reply. */
async function fakeAi(answer: (system: string) => number) {
  const seen: string[] = [];
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const [system, user] = (
      JSON.parse(text) as { messages: Array<{ content: string }> }
    ).messages.map((message) => message.content) as [string, string];
    seen.push(`${request.url}\n${system}\n${user}`);
    const status = answer(system);
    const question = questions.find((item) =>
      user.includes(`Title: ${item.title}\n`),
    )!;
    const content = system.startsWith("You prepare")
      ? { need: "x", subject: "product", evidence: Array.from({ length: 20 }, (_, n) => `E${n + 1}`) }
      : {
          labels: [{ labelKey: question.labels[0], confidence: 1 }],
          segments: [
            system.includes("IMPROVED")
              ? {
                  kind: question.expectMissing ? "missing" : "inference",
                  text: question.good,
                }
              : { kind: "inference", text: "確認します。" },
          ],
        };
    response.writeHead(status, { "content-type": "application/json" });
    response.end(
      JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }),
    );
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    seen,
    env: {
      INQUIRY_PIPELINE: "unified",
      AZURE_OPENAI_ENDPOINT: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      AZURE_OPENAI_API_KEY: "test",
      AZURE_OPENAI_DEPLOYMENT: "test-model",
    },
    close: () => server.close(),
  };
}

test("the fewest questions that can show a difference", () => {
  const all = (n: number) => chanceOf(Array.from({ length: n }, () => 1));
  assert.ok(all(MIN_TARGET_QUESTIONS) < 0.1);
  assert.ok(all(MIN_TARGET_QUESTIONS - 1) >= 0.1);
});

test("a reply the AI did not write is not scored", async () => {
  const ai = await fakeAi((system) =>
    system.includes("IMPROVED") ? 500 : 200,
  );
  try {
    const result = await runComparison({
      products: products.slice(0, 1),
      officialPages: [],
      sides: { A: { lessons: ANSWER_LESSONS }, B: { lessons: [improved] } },
      runs: 1,
      env: ai.env,
      retryWaitMs: 0,
    });
    assert.ok(result.every((reply) => (reply.score === null) === (reply.side === "B")));
    assert.equal(compare(result, products, "all").verdict, "invalid");
  } finally {
    ai.close();
  }
});

test("one command compares two sets of lessons, and hides the check questions", async () => {
  const ai = await fakeAi(() => 200);
  const directory = mkdtempSync(join(tmpdir(), "evaluation-"));
  let saved: string | undefined;
  try {
    const run = (...args: string[]) =>
      new Promise<{ code: number | null; out: string; err: string }>((done) => {
        const child = spawn(
          process.execPath,
          ["--import", "tsx", fileURLToPath(new URL("./cli.ts", import.meta.url)), ...args],
          { env: { ...process.env, ...ai.env, INIT_CWD: directory } },
        );
        let out = "";
        let err = "";
        child.stdout.on("data", (chunk) => (out += chunk));
        child.stderr.on("data", (chunk) => (err += chunk));
        child.on("close", (code) => done({ code, out, err }));
      });
    assert.equal((await run("--export", "new.json")).code, 0);
    const file = join(directory, "new.json");
    const write = (...lessons: unknown[]) =>
      writeFileSync(file, JSON.stringify(lessons));
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), ANSWER_LESSONS);
    write(...ANSWER_LESSONS, improved);

    const { code, out, err } = await run(
      "current",
      "new.json@other-model",
      "--runs",
      "1",
    );
    assert.equal(code, 0, err);
    assert.match(out, /判定: B が良い/);
    assert.match(out, /\| 確認用の質問 \| 14 \|/);
    assert.ok(ai.seen.some((text) => text.includes("/other-model/")));
    // Official pages registered once reach the questions of both products.
    const reads = ai.seen.filter((text) => text.includes("You prepare"));
    assert.ok(
      reads.every((text) => text.includes(loadOfficialPages()[0]!.url)),
    );
    // What earns points stays with us.
    assert.ok(!ai.seen.some((text) => text.includes(questions[0]!.good)));

    saved = out.match(/回答: (.+\.json)/)?.[1];
    const results = readFileSync(saved!, "utf8");
    for (const { id, use, good } of questions) {
      assert.equal(out.includes(id), use === "tune", id);
      assert.equal(results.includes(JSON.stringify(good)), use === "tune", id);
    }

    // The file that the management screen gives, and what it gets back.
    writeFileSync(
      file,
      JSON.stringify({ A: ANSWER_LESSONS, B: [...ANSWER_LESSONS, improved] }),
    );
    const part = await run("--trial", "new.json", "--runs", "1", "--only", "HKB-01");
    assert.equal(part.code, 0, part.err);
    assert.match(part.err, /目的の質問が1件しかない/);
    const partFile = part.out.match(/回答: (.+\.json)/)![1]!;
    const { complete, lessons, comparison } = JSON.parse(readFileSync(partFile, "utf8"));
    rmSync(partFile);
    assert.equal(complete, false);
    assert.equal(JSON.parse(results).complete, true);
    assert.equal(lessons.B.at(-1).lessonId, "improved");
    assert.equal(comparison.target.questions, 1);

    write({ ...improved, text: "Hakobi の質問では IMPROVED" });
    const refused = await run("current", "new.json");
    assert.equal(refused.code, 1);
    assert.match(refused.err, /製品の情報/);
  } finally {
    ai.close();
    if (saved) rmSync(saved);
    rmSync(directory, { recursive: true });
  }
});
