---
title: Check — PostgreSQL worker adapter（fetch-canonical-issue）
kind: review
status: recorded
verdict: conditional
plan: .agents/plans/algorithms/inquiry-intake-postgres-worker-adapter.md
reviewed_at: "2026-12-09"
role: reviewer
---

# Check — PostgreSQL worker adapter（fetch-canonical-issue）

## Verdict

**conditional**

本 S1 の Acceptance Criteria は pg-mem 上ですべて green。claim lease/version、inquiry `natural_key` unique、inquiry+outbox 同一 transaction、complete/fail の version 照合、worker の memory bootstrap は妥当。ただし実 PostgreSQL（`DATABASE_URL`）結合、factory の postgres 分岐自動試験、既存 DB への列追加（CREATE IF NOT EXISTS）が未充足のため無条件 pass にはしない。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/persistence test` | 11 pass |
| `pnpm --filter @alterock/domain test` | 14 pass |
| `pnpm --filter @alterock/worker test` | 1 pass |
| `pnpm --filter @alterock/persistence typecheck` | pass |
| `pnpm --filter @alterock/domain typecheck` | pass |
| `pnpm --filter @alterock/worker typecheck` | pass |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | P2 IN-FR-005/007/008（claim・inquiry unique・同 TX） | plan AC1–AC4 | pass（本切片・pg-mem） |
| ST | H1 Claim/Resolve/Publish · H2 inquiry transaction | `PostgresIntakeRepository` worker methods | pass |
| IT | worker ↔ store bootstrap | `bootstrapFetchCanonicalIssueDeps` + `createIntakeRepository` | conditional（memory 分岐中心；postgres-mode / 実 DB 未自動） |
| UT | Factors × AC | `postgres-intake-worker.test.ts` | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | PersistWorkerJobTransition（schema） | inquiry natural_key unique reject；job attempts/version/lease/updated_at | pass |
| AC2 | ClaimJob | 8 並行 process → succeeded 1 / lost_claim 7 | pass（pg-mem） |
| AC3 | ResolveInquiry · PublishInquiryAccepted | 同一 natural key 一件；outbox ≥1 | pass |
| AC4 | PersistWorkerJobTransition | stale version → null；fail → retry_wait | pass |
| AC5 | PersistWorkerJobTransition（wiring） | memory mode + worker methods；Postgres 実装は他 AC で確認 | conditional（`databaseUrl` → `mode=postgres` の自動試験なし） |

## Semantics

- Domain port（`IntakeWorkerRepository`）と Postgres adapter が同一クラスで実装され、認識オブジェクト（IntakeJob / Inquiry / Outbox）に対応する表がある。
- Factor（Claim / Resolve / Publish / job transition）が SQL transaction 境界に載っている。
- class 継承ツリーへの押し込みなし。

## Findings

### Critical

なし。

### Warning

1. **実 PostgreSQL 未接続**  
   前切片同様、`DATABASE_URL` 実結合 smoke は未実施。複数インスタンス前に必要。
2. **AC5 の Postgres 分岐が自動試験されていない**  
   `createIntakeRepository({ databaseUrl })` → `mode=postgres` の試験がない（memory のみ）。
3. **起動時 `CREATE IF NOT EXISTS` は列追加しない**  
   既存 `intake_jobs` がある環境では attempts/version/lease 列が欠けたままになり得る。migration 化が必要。
4. **resolve と complete は別 transaction**  
   complete 失敗時は `failFetchJob` を呼ぶよう改善済みだが、inquiry 確定後に job が `retry_wait` へ戻る不整合窓は残る。fail 自体が version miss の場合は claimed 残留の余地。
5. **API→worker 同一 DB の縦通し IT がない**  
   双方が `createIntakeRepository` を使う設計だが、accept→queue→fetch の結合試験は未整備（Queue OOS）。

### Suggestion

1. `infra/migrations/` へ schema を移し、起動時 DDL をやめる。
2. optional real-Postgres IT（Docker 起動時）で claim + resolve を再実行する。
3. 次切片: ClassifyFailure backoff（`nextAttemptAt`）または ensure-github-link。
4. complete 失敗時は inquiry と job を単一補償境界に寄せるか、outbox 消費前に job.state をゲートする。

## Spec gaps

なし（GitHub / backoff / 実 Queue / 本番 migration は本 plan Out of scope）。

前 Check（fetch-canonical-issue）の Warning「耐久 claim/inquiry」「worker↔API 非共有」は本切片で設計上解消。検証は pg-mem まで。

## Rollback

不要。次失敗時は同一 plan 再 Do、または migration / real-DB IT を別 S1 に分割。

## Act / next actions

1. 本 plan を Check **conditional** として閉じる。
2. 推奨次: ClassifyFailure backoff、または ensure-github-link、または実 `DATABASE_URL` smoke。
3. 並行: schema を migration 管理へ移す。
