---
title: Check — label hints from past approved Q&A
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/label-hints-from-past-qa.md
reviewed_at: "2026-12-19"
role: reviewer
---

# Check — label hints from past approved Q&A

## Verdict

**pass** — 過去 Q&A（`source.type = backlog`）の確定ラベルを Catalog / Azure OpenAI 双方の分類ヒントに組み込み、ローカル試験と API/Worker zip-deploy 後のライブ health を確認。

## Evidence

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 141 pass |
| `pnpm --filter @alterock/api test` | 44 pass |
| `pnpm --filter @alterock/worker test` | 11 pass |
| typecheck domain / api / worker | pass |

## Criterion ↔ factor

| AC | Factors | Result |
|----|---------|--------|
| AC1 | `findPastQaLabelHints` | pass — active generation の `backlog` 文書のみ返し、自己文書・非 active ラベルを除外 |
| AC2 | `CatalogLabelAssigner` | pass — 語彙ヒント非該当でも類似過去 Q&A の確定ラベルを候補に載せる |
| AC3 | `AzureOpenAILabelAssigner` | pass — 過去 Q&A 例をプロンプトに含めつつ active taxonomy 制約を維持 |
| AC4 | 0 件フォールバック | pass — 過去 Q&A なしでも従来どおり動作 |

## Live deploy

- `pnpm package:functions` → `func-alterock-api-dev` · `func-alterock-worker2-dev` 双方へ zip-deploy
- SWA `/api/health` 200 · Function `/api/health` 200

## Remaining

- 推奨 C（reclassify job）は未着手
- 保守 UI 未着手
- リポジトリ未 commit（ユーザー未依頼）
