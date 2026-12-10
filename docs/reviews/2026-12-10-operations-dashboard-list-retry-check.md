---
title: Check — operations dashboard list and poison retry (S1)
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/operations-dashboard-list-retry.md
reviewed_at: "2026-12-10"
role: reviewer
---

# Check — operations dashboard list and poison retry (S1)

## Verdict

**pass**

本 S1 の Acceptance Criteria はすべて green。企業共有問い合わせ一覧、productId 絞込み、attention（滞留／失敗）フォーカス、poison→queued 手動再試行（監査 emit）、薄い Web パネルまで揃う。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 92 pass |
| `pnpm --filter @alterock/api test` | 22 pass |
| `pnpm --filter @alterock/web test` | 16 pass |
| `pnpm --filter @alterock/persistence test` | 35 pass |
| typecheck contracts / domain / persistence / api / web | pass（exit 0） |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | operations-dashboard 初切片 | plan AC1–AC5 | pass |
| ST | ListOperationsInquiries · RetryPoisonJob | operations/* | pass |
| IT | GET/POST operations · Postgres list/retry | operations-handler · intake repo | pass |
| UT | AC1–AC4 domain · AC1–AC5 web | operations.test · client.test | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | ListOperationsInquiries | tenant 一覧 | pass |
| AC2 | ListOperationsInquiries | productId 絞込み | pass |
| AC3 | ListOperationsInquiries | focus=attention | pass |
| AC4 | RetryPoisonJob | poison→queued · audit | pass |
| AC5 | Client / Panel | App 配線 · list/retry | pass |

## Semantics

- 一覧は照会 function、再試行は明示 action。poison 状態からの復帰は監査付き境界。
- cancel（打切り）は別切片。

## Findings

### Critical

なし。

### Warning

なし（本 plan 範囲）。

### Suggestion

1. 次: cancel ops、または commit（banked work 大）。
2. attention 判定に draft/reflection 失敗を足すと横断性が上がる。
3. 認可・ロールは後段。

## Spec gaps

なし（cancel · デザイン刷新 · 集計チャートは OOS）。

## Rollback

operations domain/API/UI と intake `listInquiries` / `retryPoisonJob` を外す。

## Act / next actions

1. 本 plan を Check **pass** として閉じる。
2. 推奨次: cancel ops、または未コミット成果の commit。
