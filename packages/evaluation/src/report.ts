import type { Comparison, Reply, Row, Verdict } from "./compare.js";

const VERDICTS: Record<Verdict, string> = {
  better: "B が良い。採用の候補にできます（決めるのは approver）。",
  no_difference: "はっきりした差はありません。",
  worse: "B は採用できません。点が下がったか、誤りが増えました。",
  invalid: "比べられません。AI が答えを返さなかった質問があります。",
};

const line = (row: Row) =>
  `| ${row.name} | ${row.questions} | ${row.points.A.toFixed(0)} | ${row.points.B.toFixed(0)} | ${row.errors.A.toFixed(2)} | ${row.errors.B.toFixed(2)} | ${row.chance.toFixed(2)} |`;

const HEADER =
  "| 質問 | 件数 | A の点 | B の点 | A の誤り | B の誤り | 偶然の割合 |\n|---|---|---|---|---|---|---|";

export function reportOf(input: {
  names: { A: string; B: string };
  runs: number;
  comparison: Comparison;
  replies: Reply[];
}): string {
  const { names, runs, comparison, replies } = input;
  const changed = [
    ...new Set(
      replies
        .filter((reply) => reply.question.use === "tune")
        .map((reply) => reply.question),
    ),
  ].flatMap((question) => {
    const count = (side: "A" | "B") => {
      const found = new Map<string, number>();
      for (const reply of replies) {
        if (reply.question !== question || reply.side !== side) continue;
        for (const text of [
          ...(reply.score?.unmet ?? []).map((item) => `不足: ${item}`),
          ...(reply.score?.errors ?? []).map((item) => `誤り: ${item}`),
        ]) {
          found.set(text, (found.get(text) ?? 0) + 1);
        }
      }
      return found;
    };
    const [a, b] = [count("A"), count("B")];
    return [...new Set([...a.keys(), ...b.keys()])]
      .filter((text) => (a.get(text) ?? 0) !== (b.get(text) ?? 0))
      .map(
        (text) =>
          `- ${question.id} ${text}（A ${a.get(text) ?? 0}回、B ${b.get(text) ?? 0}回）`,
      );
  });
  return [
    `A: ${names.A} / B: ${names.B}（それぞれ${runs}回）`,
    "",
    `**判定: ${VERDICTS[comparison.verdict]}**`,
    "",
    "判定に使った点:",
    "",
    HEADER,
    line(comparison.target),
    ...(comparison.others ? [line(comparison.others)] : []),
    "",
    "内訳:",
    "",
    HEADER,
    ...comparison.rows.map(line),
    "",
    "点は100点満点。誤りは回答1件あたりの数。偶然の割合は、差がなくてもこれ以上の差が出る割合で、0.10 未満を差ありとみなす。",
    "",
    `「情報が足りない」と読んだ回答: 情報が足りない質問 ${readVague(replies, true)}、それ以外 ${readVague(replies, false)}`,
    ...(comparison.failed > 0
      ? ["", `AI が答えを返さず、採点から外した回答: ${comparison.failed}件`]
      : []),
    ...(changed.length > 0
      ? ["", "変わったところ（確認用の質問は載せない）:", "", ...changed]
      : []),
  ].join("\n");
}

/** How often the reading step was right, without naming a question. */
function readVague(replies: Reply[], vague: boolean): string {
  const written = replies.filter(
    ({ score, question }) => score && Boolean(question.vague) === vague,
  );
  return `${written.filter((reply) => reply.readVague).length}/${written.length}件`;
}
