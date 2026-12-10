---
title: Check — knowledge generation-bound document reindex (S1)
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/knowledge-generation-bound-reindex.md
reviewed_at: "2026-12-10"
role: reviewer
---

# Check — knowledge generation-bound document reindex (S1)

## Verdict

**pass**

本 S1 の Acceptance Criteria はすべて green。知識文書は generation に紐づき、search は active（または明示 generation）のみを見る。reindex は draft successor へコピーし、Activate まで旧索引を露出しない。retired への index は rejected。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 84 pass |
| `pnpm --filter @alterock/persistence test` | 34 pass |
| `pnpm --filter @alterock/api test` | 18 pass |
| typecheck contracts / domain / persistence / api | pass（exit 0） |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | knowledge-maintenance 文書紐づけ切片 | plan AC1–AC5 | pass |
| ST | index → search(active) → reindex(draft) → activate | reindex-documents-into-generation · search | pass |
| IT | Postgres generation_id · API handlers | postgres-knowledge-document · retrieval-handler | pass |
| UT | AC1–AC5 | reindex-documents-into-generation.test.ts | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | IndexKnowledgeDocument | generationId · natural key に generation | pass |
| AC2 | SearchDocumentsByLabels | active のみ · draft 非露出 | pass |
| AC3 | ReindexDocumentsIntoGeneration | draft へコピー · active 検索は旧版 | pass |
| AC4 | ActivateKnowledgeGeneration + Search | Activate 後は新 generation | pass |
| AC5 | IndexKnowledgeDocument | retired → rejected | pass |

## Semantics

- 文書は generation 認識オブジェクトに紐づく。切替は Activate 明示境界まで検索に反映しない。
- reindex は一括コピー factor。部分再索引・embedding は OOS。

## Findings

### Critical

なし。

### Warning

なし（本 plan 範囲）。

### Suggestion

1. 次: audit-and-operations、generation HTTP、または commit（banked work 大）。
2. 既存 DB への `generation_id` 追加 migration は新規表想定で足りるが、本番既存行があれば別 migration が必要。
3. reindex の HTTP/worker 露出は別 S1。

## Spec gaps

なし（embedding · 部分再索引 · 本格 HTTP/UI は OOS。contracts に generationId 載せた程度は In scope）。

## Rollback

document `generationId` · natural key 変更 · reindex factor · API generations 配線を戻す。knowledge generation switch 自体は独立。

## Act / next actions

1. 本 plan を Check **pass** として閉じる。
2. 推奨次: audit-and-operations、または未コミット成果の commit。
