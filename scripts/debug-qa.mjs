// Checks the Sikuttar debug Q&A and writes its readable version and import file.
// Usage: node scripts/debug-qa.mjs [path to the Sikuttar repository]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dirname, "../docs/operations/debug-deploy/sikuttar-qa");
const read = (name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const { questions, basedOnCommit } = read("questions.json");
const { items } = read("evaluation.json");
const sikuttar = process.argv[2];

const problems = [];
const ids = new Set(questions.map((question) => question.id));
if (ids.size !== questions.length) problems.push("duplicate id");
if (new Set(questions.map((question) => question.title)).size !== questions.length) {
  problems.push("duplicate title");
}
for (const id of Object.keys(items)) {
  if (!ids.has(id)) problems.push(`${id}: evaluation without a question`);
}
for (const { id, title, body, answer, sources } of questions) {
  const item = items[id];
  if (!title || !body) problems.push(`${id}: title and body are required`);
  if (!item || !["build", "holdout"].includes(item.use) || item.theme.length === 0) {
    problems.push(`${id}: evaluation is incomplete`);
  }
  if (item?.sameAs && !ids.has(item.sameAs)) problems.push(`${id}: unknown sameAs`);
  if (item?.use === "holdout" && answer) problems.push(`${id}: holdout has an answer`);
  if (Boolean(answer) !== sources.length > 0) {
    problems.push(`${id}: an answer needs sources, a question alone has none`);
  }
  for (const source of sikuttar ? sources : []) {
    if (!existsSync(join(sikuttar, source))) problems.push(`${id}: missing ${source}`);
  }
}
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}

const answered = questions.filter((question) => question.answer);
const open = questions.filter((question) => !question.answer);
writeFileSync(
  join(dir, "questions.md"),
  [
    "# Sikuttar の問い合わせ例（デバッグ用）",
    "",
    "`questions.json` から `node scripts/debug-qa.mjs` で作成。直接編集しない。",
    "",
    `内容は架空の問い合わせ。回答は Sikuttar の \`${basedOnCommit.slice(0, 7)}\` 時点のコードと文書に基づく。`,
    "",
    `## 質問と回答（${answered.length}件）`,
    ...answered.flatMap(({ id, title, body, answer, sources }) => [
      "",
      `### ${id} ${title}`,
      "",
      body,
      "",
      `**回答:** ${answer}`,
      "",
      `根拠: ${sources.map((source) => `\`${source}\``).join("、")}`,
    ]),
    "",
    `## 質問のみ（${open.length}件）`,
    ...open.flatMap(({ id, title, body }) => ["", `### ${id} ${title}`, "", body]),
    "",
  ].join("\n"),
);
// What the label screen imports: no holdout, nothing from evaluation.json.
const build = questions.filter(({ id }) => items[id].use === "build");
writeFileSync(
  join(dir, "import.json"),
  `${JSON.stringify(
    { items: build.map(({ id, title, body }) => ({ externalId: id, title, body })) },
    null,
    2,
  )}\n`,
);
// Separate, because a person has to approve the answers before they are imported.
writeFileSync(
  join(dir, "import-answers.json"),
  `${JSON.stringify(
    {
      items: answered.map(({ id, title, body, answer }) => ({
        externalId: id,
        title,
        body,
        answer,
      })),
    },
    null,
    2,
  )}\n`,
);
const holdout = questions.filter(({ id }) => items[id].use === "holdout").length;
console.log(
  `${questions.length} questions: ${answered.length} answered, ${open.length} open, ${holdout} holdout`,
);
