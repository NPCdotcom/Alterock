---
title: Check — knowledge maintenance HTTP
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/knowledge-maintenance-http.md
reviewed_at: "2026-12-17"
role: reviewer
---

# Check — knowledge maintenance HTTP

## Verdict

**pass** — ローカル試験に加え、API zip-deploy 後のライブ smoke まで確認。

## Evidence

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 133 pass |
| `pnpm --filter @alterock/api test` | 43 pass |
| typecheck domain / contracts / api | pass |

## Criterion ↔ factor

| AC | Factors | Result |
|----|---------|--------|
| AC1 | IndexKnowledgeDocument + taxonomy | pass — unknown key 400 |
| AC2 | EnsureTaxonomyCatalog GET | pass |
| AC3 | Deprecate / Merge | pass |
| AC4 | successor reindex; search stays active | pass |
| AC5 | AlignGenerationDocumentLabels on draft; activate explicit | pass |

## Live seed（先行）

- debug/sikuttar に manual 文書 3 件、alterbooth/_company に 1 件
- SIKUTTAR-4 根拠スロットに 3 ヒット

## Live smoke（SWA · NPCdotcom）

- GET `/api/health` 200
- GET `/api/taxonomy?tenantId=debug&homeId=sikuttar` 200 · seed 6 labels
- GET `/api/knowledge/generations?...` 200 · active v1
- POST `/api/knowledge/documents` unknown key → 400
- SIKUTTAR-4 search hits 3

## Remaining

- 保守 UI
- review API ロールは未変更
- リポジトリ未 commit（ユーザー未依頼）
