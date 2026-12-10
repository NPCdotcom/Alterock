---
title: Check — intake schema migration
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/inquiry-intake-schema-migration.md
reviewed_at: "2026-12-09"
role: reviewer
---

# Check — intake schema migration

## Verdict

**pass**

本 S1 の Acceptance Criteria はすべて green。版管理付き `applyIntakeMigrations` が旧 `intake_jobs` に `next_attempt_at` / `transport_state` を冪等追加し、`createIntakeRepository` 起動時に適用する。outbox / backoff Check の migration Warning を閉じた。実 DATABASE_URL smoke と外部 migrator 導入は Out of scope。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/persistence test` | 21 pass（migration 5 含む） |
| typecheck persistence | pass（exit 0） |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | 既存 DB 列追加の継続課題（prior Checks） | plan AC1–AC5 | pass |
| ST | H2 persistence adapter bootstrap | apply on createIntakeRepository | pass |
| IT | brownfield pg-mem legacy schema | migrate-intake-schema.test.ts | pass |
| UT | ApplyIntakeMigrations · Ensure columns | 同上 | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | EnsureJobBackoffTransportColumns | legacy → columns present | pass |
| AC2 | ApplyIntakeMigrations | 2nd apply skipped · 1 row | pass |
| AC3 | EnsureJobBackoffTransportColumns | existing row transport_state=pending | pass |
| AC4 | ApplyIntakeMigrations | createIntakeRepository({ pool }) | pass |
| AC5 | ApplyIntakeMigrations | schema_migrations id recorded | pass |

## Semantics

- Factor（Apply / Ensure）が版適用と列 ensure を分離。drizzle-kit 等スタックを必須化していない。
- recognition（schema_migrations · intake_jobs 列）を事実として追加。

## Findings

### Critical

なし。

### Warning

なし（本 plan 範囲）。

### Suggestion

1. 次切片: outbox lease、InquiryAccepted event relay、Azurite smoke。
2. 将来の列追加は `INTAKE_MIGRATIONS` に id 付きで追記する運用を続ける。
3. 実 Postgres での一度きりの smoke は環境用意後に可。

## Spec gaps

なし（live smoke · drizzle-kit · destructive migrations は OOS）。

## Rollback

不要。失敗時は migration id 未記録のため再実行可能。

## Act / next actions

1. 本 plan を Check **pass** として閉じる。
2. 推奨次: outbox lease または InquiryAccepted event relay。
