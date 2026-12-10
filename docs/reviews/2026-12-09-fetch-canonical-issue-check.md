---
title: Check — fetch-canonical-issue worker
kind: review
status: recorded
verdict: conditional
plan: .agents/plans/algorithms/inquiry-intake-fetch-canonical-issue.md
reviewed_at: "2026-12-09"
role: reviewer
---

# Check — fetch-canonical-issue worker

## Verdict

**conditional**

本 S1 の Acceptance Criteria は in-memory + mock 上ですべて green。Claim / 正本取得 / Inquiry 一意 / `InquiryAccepted.v1` / 失敗分類の factor 境界は妥当。ただし claim・inquiry の耐久一意性、retry backoff、resolve と job 完了の原子性、worker 既定 deps の process-local 性に残課題があるため無条件 pass にはしない。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 14 pass（accept + fetch AC） |
| `pnpm --filter @alterock/worker test` | 1 pass |
| `pnpm --filter @alterock/domain typecheck` | pass（直前 Do） |
| `pnpm --filter @alterock/worker typecheck` | pass（直前 Do） |
| `pnpm --filter @alterock/connectors typecheck` | pass（直前 Do） |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | P2 IN-FR-005/006/007/008/012/013/016/017（本切片範囲） | plan AC1–AC5 | conditional（AC は pass、FR-012 backoff / 耐久一意は未充足） |
| ST | H1 Factors Claim/Fetch/Resolve/Publish/Classify · H2 pipeline step 3–4 | domain orchestration + mock connector | pass（GitHub / ensure-github-link は OOS） |
| IT | plan Scope: worker 配線 | `apps/worker` queue handler + injectable deps | conditional（既定 deps は API 受理ストアと非共有） |
| UT | plan Factors × AC | `fetch-canonical-issue.test.ts` | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | ClaimJob | `fetch-canonical-issue.test.ts` 8 並行 → succeeded 1 / lost_claim 7 | pass（単一プロセス） |
| AC2 | FetchCanonicalIssue | connector title/body を採用、webhook 値と不一致を断言 | pass |
| AC3 | ResolveInquiry | 同一 natural key で inquiry 一件・reuse | pass（in-memory Map） |
| AC4 | PublishInquiryAccepted · ResolveInquiry | inquiry 作成と同時に `InquiryAccepted.v1` outbox | pass |
| AC5 | ClassifyFailure | transient→`retry_wait`、`source_not_found`→`poison` | pass（backoff 時刻は未実装） |

## Semantics

- Recognition（IntakeJob / Inquiry / SourceEvent）と Factors（Claim / Fetch / Resolve / Publish / Classify）が分離されている。
- `BacklogIssueReader` port と `MockBacklogIssueReader` 実装が分かれている。
- class 継承ツリーへの押し込みなし。Azure Functions は手段に留まっている。

## Findings

### Critical

なし。

### Warning

1. **耐久 claim / inquiry uniqueness が未配線**  
   Plan OOS（Postgres inquiry 表）どおりだが、IN-FR-005/007 の最終防衛線（DB unique + lease）は未達。複数インスタンス前に必須。
2. **IN-FR-012 exponential backoff 未実装**  
   `retry_wait` への遷移と 5 回上限はあるが、`nextAttemptAt` / backoff 計算がない。
3. **`resolveInquiryAtomic` と `completeFetchJob` が別境界**  
   inquiry/outbox 成功後に complete が version miss でも orchestration は `succeeded` を返す（戻り値未検査）。障害時に job が claimed のまま残る余地。
4. **worker 既定 deps が API 受理ストアと非共有**  
   `createFetchCanonicalIssueDeps()` が新規 in-memory を作る。試験では注入で通るが、実行時は受理ジョブを消費できない scaffolding。
5. **既存 inquiry 再利用時の outbox 再作成が非永続**  
   outbox 欠落時に `#createOutbox` するが `this.outbox` へ push しない。
6. **Inquiry / SourceEvent 状態機械の中間状態が薄い**  
   Inquiry は `classification_pending` へ直結（`accepted` 省略）。SourceEvent も `processing` を経由しない。

### Suggestion

1. 次切片で Postgres worker repository（jobs lease/version + inquiry natural key + outbox）を入れる。
2. handler の `backlog` 型を `BacklogIssueReader` に上げ、mock 依存を薄くする。
3. `source_throttled` を taxonomy に揃え、ClassifyFailure へ接続する。
4. queue 再配信時の `lost_claim` / 既 succeeded をメトリクス化する。

## Spec gaps

なし（EnsureGitHubLink・実 Azure Queue・ラベル分類は本 plan Out of scope）。

設計 H1 の「`InquiryAccepted.v1` と `ensure-github-link` job を同 transaction」は GitHub OOS のため本 Check では意図的未充足として扱う。

## Rollback

不要。次失敗時は同一 plan 再 Do、または Postgres worker adapter / backoff を別 S1 に分割。

## Act / next actions

1. 本 plan を Check **conditional** として閉じる。
2. 推奨次 S1: Postgres worker adapter（claim lease + inquiry/outbox 永続）。
3. 並行: ClassifyFailure に backoff 時刻、resolve+complete の原子性または失敗時補償。
4. 任意: 実 `DATABASE_URL` smoke（前切片の conditional 残件）。
