---
title: Check — PostgreSQL IntakeRepository adapter
kind: review
status: recorded
verdict: conditional
plan: .agents/plans/algorithms/inquiry-intake-postgres-adapter.md
reviewed_at: "2026-12-09"
role: reviewer
---

# Check — PostgreSQL IntakeRepository adapter

## Verdict

**conditional**

本 S1 の Acceptance Criteria は pg-mem 上ですべて green。`IntakeRepository` 契約と unique / transaction の骨子は妥当。ただし実 PostgreSQL（`DATABASE_URL`）での結合確認と、Postgres モード切替の自動試験が未充足のため無条件 pass にはしない。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/persistence test` | 5 pass |
| `pnpm --filter @alterock/domain test` | 9 pass |
| `pnpm --filter @alterock/api test` | 1 pass |
| `pnpm typecheck` | pass |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | P2 IN-FR-003 / IN-FR-004（durable atomic + unique） | plan AC1–AC4 | pass（本切片・pg-mem） |
| ST | H2/H4 receipt persistence boundary | `@alterock/persistence` adapter | pass |
| IT | API repository mode switch | `createIntakeRepository` + API wiring | conditional（memory 分岐のみ自動試験） |
| UT | PersistIntakeReceipt / EnforceSourceEventUniqueness | persistence tests | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | EnforceSourceEventUniqueness | duplicate insert rejects on event PK / job unique | pass |
| AC2 | PersistIntakeReceipt | accept → 1 event + 1 job + 1 transition | pass |
| AC3 | EnforceSourceEventUniqueness | second accept → duplicate、件数増なし | pass |
| AC4 | PersistIntakeReceipt | insert failure → 503、行ゼロ | pass |
| AC5 | PersistIntakeReceipt（wiring） | memory fallback tested; postgres path by code review only | conditional |

## Semantics

- Domain port（`IntakeRepository`）と persistence adapter が分離されている。
- SQL schema は recognition（SourceEvent / IntakeJob / TransitionRecord）に対応。
- class 階層の押し込みなし。

## Findings

### Critical

なし。

### Warning

1. **実 PostgreSQL 未接続**  
   Docker daemon 停止のため `DATABASE_URL` 実結合は未実施。計画は pg-mem を許容するが、複数インスタンス前に実 DB smoke が必要。
2. **AC5 の Postgres 分岐が自動試験されていない**  
   `createIntakeRepository({ databaseUrl })` → `mode=postgres` の試験がない。
3. **起動時 DDL**  
   `createIntakeRepository` が毎回 `INTAKE_SCHEMA_SQL` を流す。本番は migration 管理へ移すべき。
4. **並行レース試験が Postgres 側に薄い**  
   23505 経路はあるが、pg-mem での 20 並行 accept は未実施。

### Suggestion

1. `infra/migrations/` へ schema を移し、起動時 DDL をやめる。
2. `DATABASE_URL` がある CI/local で optional integration test を追加する。
3. 次切片で `fetch-canonical-issue` worker を開き、queued job を消費する。

## Spec gaps

なし（worker / GitHub / 全表は本 plan の Out of scope）。

## Rollback

不要。次失敗時は同一 plan 再 Do、または migration 切片へ分割。

## Act / next actions

1. 本 plan を Check conditional として閉じる。
2. 推奨次 S1: `fetch-canonical-issue` worker。
3. 並行準備: 実 Postgres smoke（Docker 起動後）と AC5 postgres-mode test。
