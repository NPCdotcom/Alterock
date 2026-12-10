---
title: Check — ClassifyFailure exponential backoff
kind: review
status: recorded
verdict: conditional
plan: .agents/plans/algorithms/inquiry-intake-classify-failure-backoff.md
reviewed_at: "2026-12-09"
role: reviewer
---

# Check — ClassifyFailure exponential backoff

## Verdict

**conditional**

本 S1 の Acceptance Criteria はすべて green。exponential backoff・`nextAttemptAt`・到来前 claim 拒否・fetch 経路配線は妥当で IN-FR-012 の核は満たす。ただし Postgres での claim gate 自動試験がなく、Queue visibility timeout 同期と既存 DB への列追加（migration）が未充足のため無条件 pass にはしない。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 24 pass |
| `pnpm --filter @alterock/persistence test` | 11 pass（backoff claim gate 専用なし） |
| `pnpm --filter @alterock/worker test` | 2 pass |
| typecheck domain / persistence / worker | pass |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | P2 IN-FR-012（backoff + 5 回後 poison） | plan AC1–AC5 | pass（本切片・domain） |
| ST | H2 backoff / nextAttemptAt 整合方針 | classify + claim gate | pass（Queue visibility は OOS） |
| IT | Postgres fail/claim 永続 | `next_attempt_at` 列 + repository 配線 | conditional（専用 pg-mem 試験なし） |
| UT | ClassifyFailure · ClaimJob | `classify-failure.test.ts` | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | ClassifyFailure | 1s/2s/4s · cap 60s（jitter 0） | pass |
| AC2 | ClassifyFailure | retry_wait + nextAttemptAt=now+1s | pass |
| AC3 | ClaimJob | nextAttemptAt 前 lost、到来後 claimed・クリア | pass（in-memory） |
| AC4 | ClassifyFailure | attempts≥max → poison・nextAttemptAt なし | pass |
| AC5 | ClassifyFailure（配線） | fetch transient → job.nextAttemptAt 設定 | pass |

## Semantics

- Factor（ClassifyFailure / ClaimJob）が遅延計算と claim 可否を分離している。
- jitter は注入可能な `random` で試験可能。スタック（Queue）を哲学中核化していない。
- recognition（IntakeJob）に `nextAttemptAt` を事実として載せる。

## Findings

### Critical

なし。

### Warning

1. **Postgres claim gate の自動試験がない**  
   `next_attempt_at` 列と fail/claim SQL はあるが、到来前 lost の pg-mem 試験がない。
2. **Azure Queue visibility timeout 未同期**  
   Plan OOS。運用では `nextAttemptAt` と visibility の二重制御が必要。
3. **既存 DB への列追加**  
   `CREATE IF NOT EXISTS` は既存 `intake_jobs` に `next_attempt_at` を追加しない。migration 化が継続課題。
4. **ensure-github-link 経路の nextAttemptAt 専用 AC がない**  
   配線はあるが AC5 証跡は fetch のみ（コードレビューで ensure も同等）。

### Suggestion

1. persistence に backoff claim gate の薄い pg-mem 試験を追加する。
2. 次切片: outbox→queue publisher（visibility と nextAttemptAt を揃える）、または Postgres link IT / live GitHub。
3. backoff パラメータ（base/cap/jitter）を設定カタログ化する場合は後続で。

## Spec gaps

なし（Queue visibility・live connector・operator UI は本 plan Out of scope）。

## Rollback

不要。次失敗時は同一 plan 再 Do、または Postgres IT / Queue 同期を別 S1 に分割。

## Act / next actions

1. 本 plan を Check **conditional** として閉じる。
2. 推奨次: outbox→queue publisher、Postgres link/backoff IT、または live GitHub adapter。
3. 並行: intake schema の migration 化。
