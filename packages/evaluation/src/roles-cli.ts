import { parseArgs } from "node:util";
import { azureOpenAIConfigFromEnv } from "@alterock/domain";
import { loadProducts } from "./products.js";
import { askAll, chooseSuggestionCutoff, roleRows } from "./roles.js";
import { byWords, loadSearchSets, type Ranker } from "./search.js";
import { byMeaning, createEmbed } from "./vectors.js";

const { values } = parseArgs({ options: { vectors: { type: "boolean" } } });

const ways: Array<{ name: string; ranker: Ranker; withLabelNames?: boolean }> = [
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
  const embed = createEmbed(config);
  ways.push(
    { name: "ベクトル", ranker: byMeaning(embed) },
    { name: "ベクトル（ラベルの名前を添える）", ranker: byMeaning(embed), withLabelNames: true },
  );
}

const products = loadProducts();
const sets = loadSearchSets(products);
console.log("ラベルだけを道筋にしたとき、正しい資料が見つかった質問の数。");
console.log("使い終わった48問で形を決めるための結果で、良し悪しの判定には使わない。");
for (const { name, ranker, withLabelNames } of ways) {
  const asked = await askAll({ products, sets, ranker, withLabelNames });
  const cutoff = chooseSuggestionCutoff(asked);
  console.log(`\n## ${name}（案を出す近さ ${cutoff} 以上）\n`);
  console.log("| 質問 | 件数 | 今 | 近い順に並べる | ＋正しい案を人が選ぶ | 要らない案（1問あたり） |");
  console.log("|---|---|---|---|---|---|");
  for (const row of roleRows(asked, cutoff)) {
    const cells = [row.today, row.ordered, row.both].map((value) => value ?? "—");
    console.log(
      `| ${row.name} | ${row.questions} | ${cells.join(" | ")} | ${row.needless.toFixed(1)} |`,
    );
  }
}
