---
title: Check — classify apply labels (mock)
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/inquiry-classify-apply-labels.md
reviewed_at: "2026-12-09"
role: reviewer
---

# Check — classify apply labels (mock)

## Verdict

**pass**

本 S1 の Acceptance Criteria はすべて green。`InquiryAcceptedQueue.v1` を mock 分類器で処理し、inquiry に labels を永続して `classified` へ進める。冪等・不正メッセージ・未知 inquiry も定義どおり。本物 AI / catalog UI / generation は Out of scope。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 43 pass |
| `pnpm --filter @alterock/persistence test` | 24 pass |
| `pnpm --filter @alterock/worker test` | 5 pass |
| typecheck domain / persistence / worker | pass（exit 0） |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | label-catalog MVP の初切片 | plan AC1–AC5 | pass（mock） |
| ST | classify queue → inquiry state | worker classifyQueue | pass |
| IT | Postgres apply | postgres-classify-apply.test.ts | pass |
| UT | processClassifyInquiry · MockLabelAssigner | domain classify tests | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | AssignInquiryLabels · ApplyInquiryClassification | domain AC1 · labels topic.defect/area.auth | pass |
| AC2 | ApplyInquiryClassification | already_classified no-op | pass |
| AC3 | ResolveClassifyMessage | rejected on bad schema | pass |
| AC4 | ApplyInquiryClassification | not_found | pass |
| AC5 | （worker） | classify-queue-handler.test.ts | pass |

## Semantics

- Label assignment は factor（action）+ port（LabelAssigner）。Mock は手段で哲学核ではない。
- Inquiry 状態遷移は明示境界（CAS on classification_status=pending）。

## Findings

### Critical

なし。

### Warning

なし（本 plan 範囲）。

### Suggestion

1. 次: タクソノミ catalog / 人確定、または AI assigner 差し替え。
2. commit（inquiry-intake + classify S1）を依頼時に。
3. rejected/not_found を poison / DLQ 方針へ接続（任意）。

## Spec gaps

なし（AI · catalog UI · reclassify は OOS）。

## Rollback

`labels` 列 migration を戻す · classify handler を stub に戻す。domain factor は単体削除可能。

## Act / next actions

1. 本 plan を Check **pass** として閉じる。
2. 推奨次: taxonomy catalog S1、または未コミット成果の commit。
