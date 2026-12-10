---
title: Check — outbox→queue publisher
kind: review
status: recorded
verdict: conditional
plan: .agents/plans/algorithms/inquiry-intake-outbox-queue-publisher.md
reviewed_at: "2026-12-09"
role: reviewer
---

# Check — outbox→queue publisher

## Verdict

**conditional**

本 S1 の Acceptance Criteria はすべて green。`PublishJobTransport` / `ComputeVisibilityTimeout` により `nextAttemptAt` と visibility が整合し、pending→delivered・retry 再送・worker timer 配線は妥当。Lane 2（JobPublisher）の核は満たす。ただし Postgres 向け transport 自動試験がなく、実 Azure Queue SDK・outbox lease・既存 DB 列追加（migration）が未充足のため無条件 pass にはしない。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 29 pass |
| `pnpm --filter @alterock/persistence test` | 11 pass（transport 専用なし） |
| `pnpm --filter @alterock/worker test` | 3 pass（outbox relay 含む） |
| typecheck domain / persistence / worker | pass（exit 0） |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | P2 IN-FR-012（backoff + queue 連携）· IN-FR-003/008（outbox 確定後配送） | plan AC1–AC5 | pass（本切片・domain/worker） |
| ST | H2 Lane 2 Outbox relay · visibility↔nextAttemptAt | publisher + timer | conditional（lease 未実装 · live Queue OOS） |
| IT | Postgres transport 永続 | `transport_state` 列 + list/mark SQL | conditional（専用 pg-mem 試験なし） |
| UT | PublishJobTransport · ComputeVisibilityTimeout | `job-queue-publisher.test.ts` · `outbox-relay.test.ts` | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | ComputeVisibilityTimeout | 5s · 過去→0 · 未設定→0 · cap 7d | pass |
| AC2 | PublishJobTransport | queued + pending → visibility 0 · delivered | pass |
| AC3 | PublishJobTransport · ComputeVisibilityTimeout | retry_wait + future nextAttemptAt → visibility 1 | pass |
| AC4 | PublishJobTransport | 2 回目 published=0 · messages 増えない | pass |
| AC5 | PublishJobTransport（fail 配線） | fail→retry_wait で pending 復帰→再送 visibility 30 | pass |

## Semantics

- Factor（PublishJobTransport / ComputeVisibilityTimeout）が配送と遅延計算を分離している。
- recognition（IntakeJob）に `transportState` を事実として載せる。クラス継承への押し込みなし。
- スタック（Azure Queue）は port（`JobQueueTransport`）経由。哲学中核化していない。

## Findings

### Critical

なし。

### Warning

1. **Postgres transport の自動試験がない**  
   `listJobsForTransport` / `markJobTransportDelivered` と `transport_state` 列はあるが、pg-mem での pending→delivered / retry 再送試験がない。
2. **実 Azure Queue transport 未接続**  
   Plan OOS。既定は `InMemoryJobQueueTransport`。本番配送は未検証。
3. **Lane 2 の outbox lease 未実装**  
   設計は「未配送 row を lease」だが、現状は pending 一覧のみ。並行 timer では at-least-once 重複送付があり得る（consumer claim で収束する前提）。
4. **既存 DB への列追加**  
   `CREATE IF NOT EXISTS` は既存 `intake_jobs` に `transport_state` を追加しない。migration 化が継続課題。

### Suggestion

1. persistence に transport list/mark の薄い pg-mem 試験を追加する（backoff claim gate と合わせて可）。
2. 次切片: live Azure Queue adapter、Postgres transport IT、または schema migration。
3. 並行 relay を抑えるなら transport 用の短い lease / claim を後続 S1 で。

## Spec gaps

なし（live Azure Queue · InquiryAccepted event relay · operator UI は本 plan Out of scope）。

## Rollback

不要。次失敗時は同一 plan 再 Do、または Postgres IT / live Queue / lease を別 S1 に分割。

## Act / next actions

1. 本 plan を Check **conditional** として閉じる。
2. 推奨次: Postgres transport IT（蓄積 Warning の解消）、live Azure Queue adapter、または migration。
3. 文脈圧力（pre_compact）が高いため、次の大きな Do は新チャット推奨。
