---
title: Check — Postgres transport / backoff IT
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/inquiry-intake-postgres-transport-it.md
reviewed_at: "2026-12-09"
role: reviewer
---

# Check — Postgres transport / backoff IT

## Verdict

**pass**

本 S1 の Acceptance Criteria はすべて green。pg-mem 上で transport list/mark・fail→pending 復帰・`publishPendingIntakeJobs` 連携・claim の `nextAttemptAt` gate を自動試験し、outbox publisher / backoff Check の Postgres IT Warning を閉じた。live Queue・lease・migration は本 plan Out of scope のため無条件 pass。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/persistence test` | 16 pass（transport IT 5 含む） |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | P2 IN-FR-012 · outbox 配送永続 | plan AC1–AC5 | pass |
| ST | H2 Lane 2 / backoff claim gate | Postgres repo 振る舞い | pass（lease・live Queue は OOS） |
| IT | Postgres transport / claim | `postgres-intake-transport.test.ts` | pass |
| UT | （本切片は IT 主） | persistence suite | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | schema property | information_schema: transport_state · next_attempt_at | pass |
| AC2 | ListJobsForTransport · MarkJobTransportDelivered | list 1 → mark delivered → list 0 | pass |
| AC3 | MarkJobTransportDelivered | stale version null · already delivered 冪等 | pass |
| AC4 | ResetTransportOnRetry · PublishJobTransport | fail→pending · republish visibility 30 | pass |
| AC5 | ClaimBeforeNextAttempt | 到来前 lost · 到来後 claimed · nextAttemptAt クリア | pass |

## Semantics

- Factor（list / mark / reset / claim gate）を試験単位にしており、recognition を class 階層へ押し込みしていない。
- 本番コード変更なし（試験追加のみ）。スタックを哲学中核化していない。

## Findings

### Critical

なし。

### Warning

なし（本 plan 範囲）。

### Suggestion

1. 次切片候補: live Azure Queue adapter、outbox lease、schema migration。
2. 実 `DATABASE_URL` smoke は環境が用意できたら別 S0/S1。

## Spec gaps

なし（live Queue · lease · migration は Out of scope）。

## Rollback

不要。

## Act / next actions

1. 本 plan を Check **pass** として閉じる。
2. 推奨次: live Azure Queue adapter、または schema migration / outbox lease。
