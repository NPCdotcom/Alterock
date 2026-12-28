import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { azureOpenAIConfigFromEnv } from "@alterock/domain";
import { loadProducts } from "./products.js";
import {
  idealCloseness,
  judgeRounds,
  LEARNINGS,
  loadWorlds,
  mistakes,
  runRounds,
  vectorCloseness,
  wordCloseness,
  type Closeness,
  type Measured,
  type Outcome,
} from "./rounds.js";
import { loadSearchSets } from "./search.js";
import { createEmbed } from "./vectors.js";

const REPEATS = 20;
const NAMES: Record<keyof typeof LEARNINGS, string> = {
  none: "学ばない",
  labels: "ラベルの学びだけ",
  closeness: "ラベルの名前を添えるだけ",
  both: "両方",
  unasked: "両方（人に聞かない）",
};

const { values } = parseArgs({
  options: { vectors: { type: "boolean" }, check: { type: "boolean" } },
});
const products = loadProducts();
const all = loadWorlds(products, loadSearchSets(products));
// Without --check, the questions kept for checking are not even read by the AI.
const worlds = values.check
  ? all
  : all.map((world) => ({
      ...world,
      inquiries: world.inquiries.filter(({ round }) => typeof round === "number"),
    }));

const ways: Array<[string, Closeness]> = [["言葉の一致", wordCloseness()]];
if (values.vectors) {
  const config = azureOpenAIConfigFromEnv({
    ...process.env,
    AZURE_OPENAI_DEPLOYMENT: process.env.AZURE_OPENAI_EMBEDDING_DEPLOYMENT,
  });
  if (!config) {
    console.error("AI の設定がありません。.env を確かめてください。");
    process.exit(1);
  }
  ways.push(["ベクトル", vectorCloseness(createEmbed(config))]);
}

const saved: Record<string, Array<[string, Outcome[]]>> = {};
// Shows what the learning can do at best; the check questions are not spent on it.
if (!values.check) ways.push(["理想の近さ（正しい資料を知っている、AI なし）", idealCloseness(worlds)]);

const mean = (list: number[]) => list.reduce((sum, value) => sum + value, 0) / list.length;
const cell = (list: Outcome[], pick: (outcome: Outcome) => number) =>
  mean(list.map(pick)).toFixed(list.length > 1 ? 1 : 0);

console.log("正しい資料が見つかった数を「ラベルだけ / 助けあり」で示す。");
for (const [name, closeness] of ways) {
  const rows: Array<[string, Outcome[]]> = [];
  for (const [key, learning] of Object.entries(LEARNINGS)) {
    rows.push([
      NAMES[key as keyof typeof LEARNINGS],
      [await runRounds({ worlds, closeness, learning, check: values.check })],
    ]);
  }
  const mistaken: Outcome[] = [];
  for (let seed = 1; seed <= REPEATS; seed += 1) {
    mistaken.push(
      await runRounds({
        worlds,
        closeness,
        learning: LEARNINGS.both,
        mistake: mistakes(0.1, seed),
        check: values.check,
      }),
    );
  }
  rows.push([`両方（判断の1割が間違い、${REPEATS}回の平均）`, mistaken]);

  saved[name] = rows;
  const sizes = rows[0]![1][0]!.asItCame.map(({ questions }) => questions);
  console.log(`\n## ${name}\n`);
  console.log(`| 学び方 | ${sizes.map((size, index) => `${index + 1}回目（${size}問）`).join(" | ")} | 要らない案（3回目、1問あたり） | 減った質問 | 増えた別名 / 結び付き |`);
  console.log("|---|---|---|---|---|---|---|");
  for (const [label, list] of rows) {
    const cells = sizes.map(
      (_, index) =>
        `${cell(list, (one) => one.asItCame[index]!.alone)} / ${cell(list, (one) => one.asItCame[index]!.helped)}`,
    );
    console.log(
      `| ${label} | ${cells.join(" | ")} | ${mean(list.map((one) => one.asItCame[2]!.needless)).toFixed(2)} | ${cell(list, (one) => one.lost.length)} | ${cell(list, (one) => one.learned.aliases)} / ${cell(list, (one) => one.learned.links)} |`,
    );
  }
  rows[0]![1][0]!.crowded.forEach((labels, index) => {
    if (labels.length === 0) return;
    const { productId } = worlds[index]!.product;
    console.log(`\n${productId}: 資料が20件を超え、分けたほうがよいラベルは ${labels.join("、")}`);
  });
  if (!values.check) continue;
  console.log("\n確認用の質問\n");
  console.log("| 学び方 | 学んだ話題・前 | 学んだ話題・後 | 学んでいない話題・前 | 学んでいない話題・後 | 要らない案（後、1問あたり） | 増えた資料（後、1問あたり） |");
  console.log("|---|---|---|---|---|---|---|");
  for (const [label, list] of rows) {
    const cells = (["seen", "unseen"] as const).flatMap((topic) =>
      (["before", "after"] as const).map(
        (when) =>
          `${cell(list, (one) => one.checks![when][topic].alone)} / ${cell(list, (one) => one.checks![when][topic].helped)}`,
      ),
    );
    const perQuestion = (pick: (measured: Measured) => number) =>
      mean(
        list.map(({ checks }) => {
          const { seen, unseen } = checks!.after;
          return (
            (pick(seen) * seen.questions + pick(unseen) * unseen.questions) /
            (seen.questions + unseen.questions)
          );
        }),
      ).toFixed(2);
    console.log(
      `| ${label} | ${cells.join(" | ")} | ${perQuestion((one) => one.needless)} | ${perQuestion((one) => one.extra)} |`,
    );
  }
  const outcomeOf = (key: keyof typeof LEARNINGS) =>
    rows.find(([label]) => label === NAMES[key])![1][0]!;
  console.log("\n先に決めた基準\n");
  for (const { name: criterion, passed, detail } of judgeRounds({
    labels: outcomeOf("labels"),
    closeness: outcomeOf("closeness"),
    both: outcomeOf("both"),
    mistaken,
  })) {
    console.log(`- ${criterion}: ${passed ? "満たした" : "満たさない"}（${detail}）`);
  }
}

// The check questions can be used once: keep everything that was measured.
if (values.check) {
  const directory = new URL("../results/", import.meta.url);
  mkdirSync(directory, { recursive: true });
  const file = `rounds-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(new URL(file, directory), JSON.stringify(saved, null, 2));
  console.log(`\n${file} に保存した。`);
}
