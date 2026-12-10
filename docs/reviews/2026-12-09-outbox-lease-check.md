---
title: Check — outbox transport lease
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/inquiry-intake-outbox-lease.md
reviewed_at: "2026-12-09"
role: reviewer
---

# Check — outbox transport lease

## Verdict

**pass**

本 S1 の Acceptance Criteria はすべて green。Lane 2 向け `transportLeaseOwner` / `transportLeaseUntil` と `claimJobsForTransport` により並行 relay の二重 claim を抑え、publish は claim→send→mark（失敗時 release）。worker job lease とは分離。InquiryAccepted relay / Azurite smoke は Out of scope。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 34 pass |
| `pnpm --filter @alterock/persistence test` | 22 pass |
| `pnpm --filter @alterock/worker test` | 4 pass |
| typecheck domain / persistence / worker | pass（exit 0） |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | H2 Lane 2「未配送を lease」 | plan AC1–AC5 | pass |
| ST | outbox relay 並行 | claim + publish | pass |
| IT | Postgres claim 排他 | postgres-intake-transport-lease.test.ts | pass |
| UT | Claim/Release/PublishWithLease | outbox-lease.test.ts | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | ClaimJobsForTransport | 8 並行 → winner 1 | pass |
| AC2 | ClaimJobsForTransport | lease 中 2nd=0 | pass |
| AC3 | ClaimJobsForTransport | 期限後 reclaim | pass |
| AC4 | PublishWithTransportLease · ReleaseTransportLease | fail→release→再 publish | pass |
| AC5 | PublishWithTransportLease | delivered · lease cleared · re-claim 0 | pass |

## Semantics

- Factor（Claim / Release / PublishWithLease）が配送排他を担う。worker claim lease とフィールド分離。
- recognition に transport lease 事実を追加。スタック必須化なし。

## Findings

### Critical

なし。

### Warning

なし（本 plan 範囲）。

### Suggestion

1. 次切片: InquiryAccepted event relay、または Azurite smoke。
2. relayId を worker 起動 ID に固定すると運用追跡しやすい。
3. leaseMs の設定カタログ化は後続可。

## Spec gaps

なし（InquiryAccepted relay · Azurite · SKIP LOCKED 必須化は OOS）。

## Rollback

不要。列追加は migration で冪等。

## Act / next actions

1. 本 plan を Check **pass** として閉じる。
2. 推奨次: InquiryAccepted event relay または Azurite smoke。
