---
title: Check — Azurite queue smoke
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/inquiry-intake-azurite-queue-smoke.md
reviewed_at: "2026-12-09"
role: reviewer
---

# Check — Azurite queue smoke

## Verdict

**pass**

本 S0 の Acceptance Criteria はすべて green。`AzureJobQueueTransport` が Azurite 上で queue 作成・send・peek・visibilityTimeout を通し、未起動時はテストが Azurite を自己起動する。Docker Desktop 依存なし。Functions host / production Azure は Out of scope。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/connectors test` | 4 pass（unit） |
| `pnpm --filter @alterock/connectors test:smoke` | 4 pass（Azurite self-start） |
| typecheck connectors | pass（exit 0） |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | live Queue 配線の継続課題 | plan AC1–AC5 | pass（local Azurite） |
| ST | JobPublisher Azure adapter | Azurite round-trip | pass |
| IT | Azurite smoke | azure-job-queue-azurite.smoke.ts | pass |
| UT | （既存 fake client） | azure-job-queue-transport.test.ts | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | SendJobQueueMessageLive | create + send · approx count ≥1 | pass |
| AC2 | VerifyQueueMessageReadable | peek JSON schemaVersion | pass |
| AC3 | SendJobQueueMessageLive | visibility 5 · receive 0 | pass |
| AC4 | （harness） | self-start when offline | pass |
| AC5 | ResolveQueueTransport | FromEnv(Azurite conn) non-null | pass |

## Semantics

- Stack（Azurite）は検証手段。domain port / adapter 境界を崩していない。
- well-known emulator key は local only（本番 MI 方針と分離）。

## Findings

### Critical

なし。

### Warning

なし（本 plan 範囲）。

### Suggestion

1. 次: classify capability、または inquiry-intake の commit。
2. CI で smoke を常時回す場合は専用 job + cache（任意）。
3. Docker Desktop 経路は不要になったが、チーム好みで compose 追加可。

## Spec gaps

なし（Functions host · prod Azure は OOS）。

## Rollback

不要。`test:smoke` は既定 `test` から分離。

## Act / next actions

1. 本 plan を Check **pass** として閉じる。
2. 推奨次: classify capability、または未コミット成果の commit。
