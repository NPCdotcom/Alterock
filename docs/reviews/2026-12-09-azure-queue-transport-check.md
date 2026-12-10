---
title: Check — live Azure Queue transport
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/inquiry-intake-azure-queue-transport.md
reviewed_at: "2026-12-09"
role: reviewer
---

# Check — live Azure Queue transport

## Verdict

**pass**

本 S1 の Acceptance Criteria はすべて green。`AzureJobQueueTransport` が `JobQueueTransport` を実装し、visibility 転送・queue ensure・MI 優先 factory・worker 切替が揃った。実 Azure / Azurite への CI smoke は plan Out of scope。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/connectors test` | 4 pass |
| `pnpm --filter @alterock/worker test` | 4 pass |
| typecheck connectors / worker | pass（exit 0） |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | P2 IN-FR-012 · Lane 2 JobPublisher live 配送 | plan AC1–AC5 | pass（adapter 切片） |
| ST | H2 outbox → Azure Queue | connectors + worker resolve | pass（live smoke OOS） |
| IT | （live Queue OOS） | fake sender unit | pass（意図的に UT） |
| UT | SendJobQueueMessage · ResolveQueueTransport | azure-job-queue-transport.test.ts · outbox-relay.test.ts | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | SendJobQueueMessage | JSON body · queueName | pass |
| AC2 | SendJobQueueMessage | visibility 30 / 0 | pass |
| AC3 | SendJobQueueMessage | createIfNotExists 1 回/queue | pass |
| AC4 | ResolveQueueTransport | URL 優先 · conn · null | pass |
| AC5 | ResolveQueueTransport | worker azure / memory / injected | pass |

## Semantics

- Factor（Send / Resolve）が port 実装と選択を分離。recognition を class 階層へ押し込みしていない。
- Auth は account URL + DefaultAzureCredential 優先、connection string は local/dev フォールバック（Key をハードコードしない）。
- スタック（Azure SDK）は means；domain port が正本。

## Findings

### Critical

なし。

### Warning

なし（本 plan 範囲）。

### Suggestion

1. Azurite または開発 Storage への薄い smoke（手動/S0）で実配送を一度確認する。
2. 次切片: schema migration、outbox lease、InquiryAccepted event relay、または Bicep で Queue + MI 配線。
3. Functions 側の message デコード設定（base64）が環境でずれる場合は host.json を確認。

## Spec gaps

なし（live CI smoke · lease · migration · infra は Out of scope）。

## Rollback

不要。失敗時は env を外して in-memory に戻せる。

## Act / next actions

1. 本 plan を Check **pass** として閉じる。
2. 推奨次: schema migration / outbox lease / InquiryAccepted relay / Azurite smoke。
