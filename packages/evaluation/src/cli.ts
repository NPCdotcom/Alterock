import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { ANSWER_LESSONS, azureOpenAIConfigFromEnv } from "@alterock/domain";
import {
  compare,
  judgeNoHarm,
  MIN_TARGET_QUESTIONS,
  questionsFor,
  TARGETS,
  type Target,
} from "./compare.js";
import {
  loadOfficialPages,
  loadProducts,
  parseLessons,
  productDataInLessons,
} from "./products.js";
import { reportOf } from "./report.js";
import { runComparison, type Side } from "./run.js";
import { findAsLearned, loadWorlds, vectorCloseness } from "./rounds.js";
import { loadSearchSets } from "./search.js";
import { createEmbed, moreByMeaning } from "./vectors.js";

const USAGE = `使い方:
  pnpm compare-prompts --export <ファイル>        今の決まりを書き出す
  pnpm compare-prompts <A> <B> [--runs 3] [--target ${Object.keys(TARGETS).join("|")}] [--only TMG-13,HKB-13]
  pnpm compare-prompts --trial <ファイル>         管理画面で受け取った試験用のファイルで比べる
  pnpm compare-prompts --vectors                 今の検索と、ベクトルを足した検索で比べる
  pnpm compare-prompts --learned [--runs 5]      今の検索と、運用から学んだ検索で比べる

A と B は、決まりのファイル（JSON）、または今の決まりを表す current。
モデルも替えるときは「current@デプロイ名」のように書く。`;

// pnpm runs this in the package folder; paths are meant from where it was typed.
const pathOf = (path: string) => resolve(process.env.INIT_CWD ?? ".", path);

function sideOf(value: string): Side {
  const [source = "", deployment] = value.split("@");
  return {
    lessons: source === "current" ? ANSWER_LESSONS : readLessons(source),
    deployment: deployment || undefined,
  };
}

function readLessons(source: string) {
  try {
    return parseLessons(JSON.parse(readFileSync(pathOf(source), "utf8")));
  } catch (error) {
    return fail(`${source} を読めません: ${(error as Error).message}`);
  }
}

function readTrial(source: string): Record<"A" | "B", Side> {
  try {
    const { A, B } = JSON.parse(readFileSync(pathOf(source), "utf8"));
    return { A: { lessons: parseLessons(A) }, B: { lessons: parseLessons(B) } };
  } catch (error) {
    return fail(`${source} を読めません: ${(error as Error).message}`);
  }
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    export: { type: "string" },
    runs: { type: "string", default: "3" },
    target: { type: "string", default: "all" },
    only: { type: "string" },
    trial: { type: "string" },
    vectors: { type: "boolean" },
    learned: { type: "boolean" },
  },
});

if (values.export) {
  writeFileSync(pathOf(values.export), `${JSON.stringify(ANSWER_LESSONS, null, 2)}\n`, { flag: "wx" });
  console.log(`${values.export} に書き出しました。`);
  process.exit(0);
}
const trial = values.trial && readTrial(values.trial);
const ways = [trial, values.vectors, values.learned].filter(Boolean).length;
if (ways > 1 || (ways > 0 && positionals.length > 0)) fail(USAGE);
const [nameA, nameB] = trial
  ? ["今の決まり", "候補を足した決まり"]
  : values.vectors
    ? ["今の検索", "ベクトルを足した検索"]
    : values.learned
      ? ["今の検索", "運用から学んだ検索"]
      : positionals;
const runs = Number(values.runs);
if (
  !nameA ||
  !nameB ||
  positionals.length > 2 ||
  !Number.isInteger(runs) ||
  runs < 1 ||
  !Object.hasOwn(TARGETS, values.target)
) {
  fail(USAGE);
}
const env: NodeJS.ProcessEnv = {
  ...process.env,
  // What the live API uses.
  INQUIRY_PIPELINE: process.env.INQUIRY_PIPELINE ?? "unified",
};
const documentsAdded: number[] = [];
function embedOrFail() {
  const config = azureOpenAIConfigFromEnv({
    ...env,
    AZURE_OPENAI_DEPLOYMENT: env.AZURE_OPENAI_EMBEDDING_DEPLOYMENT,
  });
  if (!config) {
    return fail(".env に AZURE_OPENAI_EMBEDDING_DEPLOYMENT などの AI の設定を書いてください。");
  }
  return createEmbed(config);
}
async function sidesOfSearch(): Promise<Record<"A" | "B", Side>> {
  const lessons = ANSWER_LESSONS;
  const embed = embedOrFail();
  if (values.vectors) {
    return { A: { lessons }, B: { lessons, more: moreByMeaning(embed, documentsAdded) } };
  }
  const { find, outcome } = await findAsLearned({
    worlds: loadWorlds(ownProducts, loadSearchSets(ownProducts)),
    closeness: vectorCloseness(embed),
    questions: ownProducts.flatMap(({ questions }) =>
      questions.map(({ title, body }) => `${title}\n${body}`),
    ),
    extra: documentsAdded,
  });
  console.log(`学んだもの: 別名 ${outcome.aliases}、結び付き ${outcome.links}`);
  return { A: { lessons }, B: { lessons, instead: find } };
}
const ownProducts = loadProducts();
const ofSearch = values.vectors || values.learned;
const sides =
  trial || (ofSearch ? await sidesOfSearch() : { A: sideOf(nameA), B: sideOf(nameB) });
if (
  !env.AZURE_OPENAI_ENDPOINT ||
  !env.AZURE_OPENAI_API_KEY ||
  (!env.AZURE_OPENAI_DEPLOYMENT && !(sides.A.deployment && sides.B.deployment))
) {
  fail(
    "AI の設定がありません。.env に AZURE_OPENAI_ENDPOINT、AZURE_OPENAI_API_KEY、AZURE_OPENAI_DEPLOYMENT を書いてください。",
  );
}
// With 7 documents a product, there is hardly anything unrelated to add.
const searchSets = ofSearch ? loadSearchSets(ownProducts) : [];
const products = ownProducts.map((product, index) => ({
  ...product,
  documents: [...product.documents, ...(searchSets[index]?.documents ?? [])],
}));
for (const [name, side] of Object.entries(sides)) {
  const found = productDataInLessons(side.lessons, products);
  if (found.length > 0) {
    fail(`${name} の決まりに、製品の情報が入っています: ${found.join("、")}`);
  }
}

// Checked against the names of every product above, then narrowed.
const only = values.only?.split(",").map((id) => id.trim());
const known = new Set(products.flatMap(({ questions }) => questions.map(({ id }) => id)));
const unknown = only?.filter((id) => !known.has(id)) ?? [];
if (unknown.length > 0) fail(`質問がありません: ${unknown.join("、")}`);
const chosen = products
  .map((product) => ({
    ...product,
    questions: product.questions.filter(({ id }) => !only || only.includes(id)),
  }))
  .filter(({ questions }) => questions.length > 0);

const asked = questionsFor(values.target as Target, chosen);
if (asked < MIN_TARGET_QUESTIONS) {
  console.error(
    `注意: 目的の質問が${asked}件しかないため、すべて良くなっても「B が良い」にはなりません。${MIN_TARGET_QUESTIONS}件以上が必要です。`,
  );
}

const replies = await runComparison({
  products: chosen,
  officialPages: loadOfficialPages(),
  sides,
  runs,
  env,
  onReply: (done, total) => {
    if (done % 12 === 0 || done === total) console.error(`${done}/${total}`);
  },
});
const comparison = compare(replies, chosen, values.target as Target);
const report = reportOf({
  names: { A: nameA, B: nameB },
  runs,
  comparison,
  replies,
});
const directory = fileURLToPath(new URL("../results/", import.meta.url));
mkdirSync(directory, { recursive: true });
const file = resolve(
  directory,
  `${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
);
writeFileSync(
  file,
  `${JSON.stringify(
    {
      A: nameA,
      B: nameB,
      runs,
      complete: !only,
      ...(ofSearch && { search: values.vectors ? "vectors" : "learned", documentsAdded }),
      lessons: { A: sides.A.lessons, B: sides.B.lessons },
      deployment: {
        A: sides.A.deployment ?? env.AZURE_OPENAI_DEPLOYMENT,
        B: sides.B.deployment ?? env.AZURE_OPENAI_DEPLOYMENT,
      },
      comparison,
      // Replies to check questions are left out on purpose.
      replies: replies
        .filter((reply) => reply.question.use === "tune")
        .map(({ question, ...reply }) => ({ id: question.id, ...reply })),
    },
    null,
    2,
  )}\n`,
);
if (documentsAdded.length > 0) {
  const total = documentsAdded.reduce((sum, value) => sum + value, 0);
  console.log(`足した資料: 1回答あたり平均${(total / documentsAdded.length).toFixed(1)}件`);
}
if (values.learned) {
  const { passed, detail } = judgeNoHarm(comparison);
  console.log(`回答を悪くしない: ${passed ? "満たした" : "満たさない"}（${detail}）\n`);
}
console.log(`${report}\n\n調整に使える質問の回答: ${file}`);
// Not process.exit: on Windows it can crash while connections are closing.
process.exitCode = comparison.verdict === "invalid" ? 1 : 0;
