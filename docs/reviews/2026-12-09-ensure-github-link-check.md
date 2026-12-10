---
title: Check — ensure-github-link worker
kind: review
status: recorded
verdict: conditional
plan: .agents/plans/algorithms/inquiry-intake-ensure-github-link.md
reviewed_at: "2026-12-09"
role: reviewer
---

# Check — ensure-github-link worker

## Verdict

**conditional**

本 S1 の Acceptance Criteria は in-memory + mock 上ですべて green。Inquiry 作成時の link job 発行、marker 付き一意 Issue、`reconciliation_required` での再 create 抑制、失敗分類の骨格は妥当。ただし Postgres 経路の自動試験欠如、live GitHub 未接続、prepare/create/finalize の外部書込窓、backoff 未実装のため無条件 pass にはしない。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 19 pass |
| `pnpm --filter @alterock/persistence test` | 11 pass（既存 worker adapter；link 専用 AC なし） |
| `pnpm --filter @alterock/worker test` | 2 pass |
| typecheck domain / persistence / connectors / worker | pass |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | P2 IN-FR-009/010/011/016（本切片範囲） | plan AC1–AC5 | pass（mock）；FR-010 timeout-after-write は mock 注入で部分充足 |
| ST | H1 EnsureGitHubLink · H2 Lane 4 · Boundary D | domain orchestration + ExternalLink states | pass（live API OOS） |
| IT | worker 配線 · Postgres external_links | queue handler + schema/methods | conditional（Postgres link 専用試験なし；実 Queue OOS） |
| UT | Factors Claim / Ensure / Classify | `ensure-github-link.test.ts` | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | EnsureGitHubLink（job 発行）· ResolveInquiry | fetch 成功後に `ensure-github-link:{inquiryId}:1` queued | pass |
| AC2 | EnsureGitHubLink | 二重 job でも create 1 回・link 1 件 | pass（in-memory） |
| AC3 | EnsureGitHubLink | title/body が canonical；marker 含有；webhook body 不使用 | pass |
| AC4 | EnsureGitHubLink · ClassifyFailure | unknown_outcome → reconciliation_required；再実行で createCalls 増なし | pass |
| AC5 | ClassifyFailure | destination_throttled→retry_wait；permanent→poison | pass |

## Semantics

- Recognition（ExternalLink / Inquiry / IntakeJob）と Factors（Claim / Ensure / Classify）が分離されている。
- `GitHubIssueWriter` port と mock adapter が分かれている。
- DB と GitHub API を分散 transaction にせず、`creating` / `reconciliation_required` で結果不明を状態化している（Boundary D 準拠）。
- class 継承ツリーへの押し込みなし。

## Findings

### Critical

なし。

### Warning

1. **Postgres `external_links` / link job 発行の自動試験がない**  
   schema と `PostgresIntakeRepository` メソッドはあるが、pg-mem で AC1–AC4 相当を回していない。
2. **live GitHub 未接続**  
   Plan OOS。本番前に contract suite（findByMarker / create / taxonomy）が必要。
3. **prepare → create → finalize の窓**  
   create 成功後 finalize 前クラッシュは marker 検索で回復する想定だが、marker 欠落時の誤再 create リスクは live で要検証。
4. **exponential backoff 未実装**  
   前切片からの継続。`retry_wait` のみ。
5. **outbox→queue 配送が未実装**  
   handler 配線はあるが、committed job を Queue へ載せる publisher はない（Queue OOS）。

### Suggestion

1. persistence に ensure-github-link 用 pg-mem AC（job 発行・link unique・reconciliation）を追加する。
2. 次切片: ClassifyFailure backoff、または live GitHub adapter、または outbox publisher。
3. marker 形式を glossary / 要件へ短い正本として固定する。
4. `creating` からの reclaim ポリシー（即 create 可否）を設計ノートへ明示する。

## Spec gaps

なし（live GitHub・実 Queue・分類・backoff は本 plan Out of scope）。

## Rollback

不要。次失敗時は同一 plan 再 Do、または Postgres link IT / live connector を別 S1 に分割。

## Act / next actions

1. 本 plan を Check **conditional** として閉じる。
2. 推奨次: ClassifyFailure backoff、live GitHub adapter、または Postgres link IT / migration。
3. 並行: outbox→queue publisher の薄切片。
