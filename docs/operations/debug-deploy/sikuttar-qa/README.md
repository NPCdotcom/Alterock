# Sikuttar の問い合わせ例

Alterock のラベルと回答を試すための、架空の問い合わせ60件。実際の問い合わせは含まない。

| ファイル | 用途 |
|---|---|
| [questions.md](questions.md) | 人が読む版。`questions.json` から作成する |
| `questions.json` | 質問、回答、回答の根拠 |
| `import.json` | 管理画面の「ラベル」から読み込むファイル。`build` の51件の質問だけで、回答は含まない。自動で作成する |
| `import-answers.json` | 回答がある24件の質問と回答。文書を作る前に、回答を人が確認してから同じ画面で読み込む。自動で作成する |
| `evaluation.json` | 採点用。話題の目安、難しさ、確認用（`holdout`）かどうか。AI には渡さない |

- `holdout` の9件は、ラベルや文書を作るときに使わず、出来を確かめるときだけ使う。
- `theme` は人が付けた話題の目安で、ラベルの正解ではない。
- 変更したら `node scripts/debug-qa.mjs <Sikuttar のパス>` で検査し、`questions.md`、`import.json`、`import-answers.json` を作り直す。
