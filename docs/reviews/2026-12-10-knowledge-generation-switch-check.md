---
title: Check — knowledge index generation switch (S1)
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/knowledge-generation-switch.md
reviewed_at: "2026-12-10"
role: reviewer
---

# Check — knowledge index generation switch (S1)

## Verdict

**pass**

本 S1 の Acceptance Criteria はすべて green。ホーム単位の `label_index` generation を Ensure → successor draft → Activate → Rollback できる。active 切替は明示境界のみ。文書再索引・ベクター・HTTP/UI は Out of scope。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 79 pass |
| `pnpm --filter @alterock/persistence test` | 34 pass |
| `pnpm --filter @alterock/worker test` | 5 pass |
| typecheck domain / persistence / worker | pass（exit 0） |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | knowledge-maintenance 初切片（generation） | plan AC1–AC5 | pass |
| ST | ensure → draft → activate → rollback | switch-knowledge-generation | pass |
| IT | Postgres knowledge_generations | postgres-knowledge-generation.test.ts | pass |
| UT | AC1–AC5 | knowledge-generation.test.ts | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | EnsureKnowledgeGeneration | active v1 | pass |
| AC2 | EnsureKnowledgeGeneration | existing 冪等 | pass |
| AC3 | CreateKnowledgeGenerationSuccessor | draft v2 · active 維持 | pass |
| AC4 | ActivateKnowledgeGeneration | draft→active · 旧 retired · already_active | pass |
| AC5 | RollbackKnowledgeGeneration | 直前 retired 復帰 · 無ければ rejected | pass |

## Semantics

- generation は認識オブジェクト（版 · state）。切替は Activate/Rollback factor の明示境界。
- 文書索引への紐づけは後段。本 S1 は pointer / 版管理のみ。

## Findings

### Critical

なし。

### Warning

なし（本 plan 範囲）。

### Suggestion

1. 次: 文書を generation に紐づける再索引、HTTP、または commit。
2. partial unique（one active）は DB 制約として後段で強化可。
3. commit は依頼時に（banked work 大）。

## Spec gaps

なし（document binding · vector · HTTP/UI · AI 保守は OOS）。

## Rollback

knowledge_generations migration · domain `knowledge/*` を削除。taxonomy / retrieval は影響なし。

## Act / next actions

1. 本 plan を Check **pass** として閉じる。
2. 推奨次: generation 付き再索引、audit、または未コミット成果の commit。
