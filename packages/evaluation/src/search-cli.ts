import { parseArgs } from "node:util";
import { azureOpenAIConfigFromEnv } from "@alterock/domain";
import { loadOfficialPages, loadProducts } from "./products.js";
import {
  addedBy,
  byWords,
  chanceBetween,
  chooseCutoff,
  loadSearchSets,
  searchAll,
  searchRows,
  type Ranker,
  type Searched,
} from "./search.js";
import { byMeaning, createEmbed } from "./vectors.js";

const { values } = parseArgs({
  options: { check: { type: "boolean" }, vectors: { type: "boolean" } },
});

const times: number[] = [];
const ways: Array<{ name: string; ranker: Ranker }> = [
  { name: "言葉の一致", ranker: byWords },
];
if (values.vectors) {
  const config = azureOpenAIConfigFromEnv({
    ...process.env,
    AZURE_OPENAI_DEPLOYMENT: process.env.AZURE_OPENAI_EMBEDDING_DEPLOYMENT,
  });
  if (!config) {
    console.error(
      "AI の設定がありません。.env に AZURE_OPENAI_ENDPOINT、AZURE_OPENAI_API_KEY、AZURE_OPENAI_EMBEDDING_DEPLOYMENT を書いてください。",
    );
    process.exit(1);
  }
  ways.push({ name: "ベクトル", ranker: byMeaning(createEmbed(config), times) });
}

const products = loadProducts();
// Without --check, the questions kept for checking are not even asked.
const sets = loadSearchSets(products).map((set) => ({
  ...set,
  questions: set.questions.filter(({ use }) => values.check || use === "tune"),
}));
const ofUse = (searched: Searched[], use: "tune" | "check") =>
  searched.filter(({ question }) => question.use === use);

const measured: Array<{ name: string; searched: Searched[]; cutoff: number }> = [];
for (const { name, ranker } of ways) {
  const searched = await searchAll({
    products,
    sets,
    officialPages: loadOfficialPages(),
    ranker,
  });
  const cutoff = chooseCutoff(ofUse(searched, "tune"));
  if (cutoff === null) {
    console.log(`${name}: 余分な資料を抑えられる近さがありません。`);
    continue;
  }
  measured.push({ name, searched, cutoff });
}

function show(
  title: string,
  pick: (searched: Searched[]) => Searched[],
) {
  console.log(`\n## ${title}`);
  for (const { name, searched, cutoff } of measured) {
    console.log(`\n${name}（近さ ${cutoff} 以上。調整用の質問で決めた値）\n`);
    console.log(`| 質問 | 件数 | ラベルだけ | ${name}だけ | ラベル＋${name} | 足した余分（1問あたり） |`);
    console.log("|---|---|---|---|---|---|");
    for (const row of searchRows(pick(searched), cutoff)) {
      const cells = [row.labels, row.alone, row.both].map((value) => value ?? "—");
      console.log(
        `| ${row.name} | ${row.questions} | ${cells.join(" | ")} | ${row.unrelated.toFixed(1)} |`,
      );
    }
  }
  const [words, vectors] = measured;
  if (words && vectors) {
    const chance = chanceBetween(
      { ...words, searched: pick(words.searched) },
      { ...vectors, searched: pick(vectors.searched) },
    );
    console.log(`\n目的の質問での、言葉の一致とベクトルの差の偶然の割合: ${chance.toFixed(3)}`);
  }
}

console.log("正しい資料が見つかった質問の数");
show("調整用の質問", (searched) => ofUse(searched, "tune"));
if (values.check) {
  show("確認用の質問", (searched) => ofUse(searched, "check"));
  show("合計", (searched) => searched);
}

for (const { name, searched, cutoff } of measured) {
  console.log(`\n## 調整用で、${name}を足しても見つからない質問\n`);
  for (const one of ofUse(searched, "tune")) {
    const { question, labels, ranked } = one;
    const found = [...labels, ...addedBy(one, cutoff)];
    if (question.right.length === 0 || question.right.some((id) => found.includes(id))) {
      continue;
    }
    const place = ranked.findIndex(({ id }) => question.right.includes(id));
    console.log(
      `- ${question.id} ${question.title}: 正しい資料の近さ ${ranked[place]!.score.toFixed(2)}（${place + 1}番目）`,
    );
  }
}

if (times.length > 0) {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (share: number) =>
    Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]!);
  console.log(`\nベクトルで増えた時間: 中央値 ${at(0.5)} ミリ秒、遅いほうの1割 ${at(0.9)} ミリ秒以上`);
}
