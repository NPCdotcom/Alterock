---
title: Check — operations cancel poison job (S1)
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/operations-cancel-poison-job.md
reviewed_at: "2026-12-10"
role: reviewer
---

# Check — operations cancel poison job (S1)

## Verdict

**pass**

本 S1 の Acceptance Criteria はすべて green。poison job を `cancelled` へ明示打切りでき、監査を残し、attention から外れ、薄い UI の Cancel から実行できる。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 93 pass |
| `pnpm --filter @alterock/api test` | 23 pass |
| `pnpm --filter @alterock/web test` | 16 pass |
| typecheck contracts / domain / persistence / api / web | pass（exit 0） |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | IN-FR-014 cancel 切片 | plan AC1–AC5 | pass |
| ST | CancelPoisonJob | cancel-poison-job.ts | pass |
| IT | POST /operations/jobs/{id}/cancel | operations-handler | pass |
| UT | cancel · attention clear · client | operations.test · client.test | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | CancelPoisonJob | poison→cancelled | pass |
| AC2 | CancelPoisonJob | not_poison / 409 | pass |
| AC3 | emitAudit | job.poison_cancelled | pass |
| AC4 | ListOperationsInquiries | cancelled は attention 外 | pass |
| AC5 | Client / Panel | Cancel ボタン · path | pass |

## Semantics

- cancel は明示 decision 境界。cancelled は終端状態で自動再試行しない。
- retry と対称の運用操作。再オープンは OOS。

## Findings

### Critical

なし。

### Warning

なし（本 plan 範囲）。

### Suggestion

1. 次: commit（banked work 大）を強く推奨。
2. cancelled からの再オープンが必要なら別 S1。
3. 認可・ロールは後段。

## Spec gaps

なし（再オープン · 一括 cancel · 認可は OOS）。

## Rollback

`cancelled` state · CancelPoisonJob · cancel API/UI を外す。retry 経路は独立。

## Act / next actions

1. 本 plan を Check **pass** として閉じる。
2. 推奨次: commit（未コミット成果が非常に大きい）。
