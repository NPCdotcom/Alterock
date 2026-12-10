---
title: Check — Accept SourceEvent durable receipt
kind: review
status: recorded
verdict: conditional
plan: .agents/plans/algorithms/inquiry-intake-accept-source-event.md
reviewed_at: "2026-12-09"
role: reviewer
---

# Check — Accept SourceEvent（durable receipt）

## Verdict

**conditional**

本 S1 の Acceptance Criteria はすべて満たし、試験は再実行で green。ただし本番耐久性・HTTP handler 直接試験・秘密情報の既定値に残課題があるため、無条件 pass にはしない。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 9 pass |
| `pnpm --filter @alterock/api test` | 1 pass |
| `pnpm typecheck` | pass |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | P2 `inquiry-intake/要件.md` IN-FR-001〜004, IR-20 の受理切片 | plan AC1–AC5 | pass（本切片範囲） |
| ST | H4 `inquiry-intake-receipt.md` receipt 境界 | GitHub 未作成・正本取得未実施 | pass（scope 遵守） |
| IT | plan Scope / API wiring | `apps/api` → domain `acceptSourceEvent` | conditional（handler 自体の HTTP 試験なし） |
| UT | Factors Validate/Route/DeriveKey/Accept | `accept-source-event.test.ts` | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | ValidateSourceEvent, ResolveSourceRouting | `packages/domain/src/intake/accept-source-event.test.ts` 400/401/403/409 | pass |
| AC2 | DeriveSourceEventKey, AcceptSourceEvent | same; inbox+job+transition 作成後に 202 accepted | pass |
| AC3 | AcceptSourceEvent | sequential + 20 concurrent; inbox/job 一件 | pass（単一プロセス in-memory） |
| AC4 | AcceptSourceEvent | failNextWrite → 503、記録ゼロ | pass |
| AC5 | AcceptSourceEvent, ResolveSourceRouting | productIds=[] / shareScope=company | pass |

## Semantics

- Recognition（SourceEvent / SourceRouting）と Factors（Validate / Resolve / Derive / Accept）が分離されている。
- class 継承ツリーへの押し込みなし。
- スタック（Azure Functions）は手段として使われ、哲学中核化なし。

## Findings

### Critical

なし。

### Warning

1. **耐久ストアが process-local in-memory**  
   計画上は承認済みだが、Functions 複数インスタンスでは冪等性が崩れる。PostgreSQL adapter が次必須。
2. **API test が handler を直接叩いていない**  
   `apps/api/src/backlog-webhook.test.ts` は domain 呼び出しのみ。Azure Functions HTTP 経路の IT が未整備。
3. **既定 webhook secret が `dev-secret`**  
   `apps/api/src/index.ts`。非ローカルでは必須環境変数化が必要。
4. **AC3 の並行保証は同期 Map 前提**  
   repository が await を挟む実装になると check-then-act 競合が残る。DB unique constraint が最終防衛線。

### Suggestion

1. `sourceEventKey` の fingerprint 規則を glossary / 要件へ短い正本として固定する。
2. allowlist を単一 env から設定カタログへ移す（次の product registry 切片で可）。
3. 旧 `ingest/backlog` 経路は削除済み。移行メモを短く残すとよい。

## Spec gaps

なし（本 plan scope 外の正本取得・GitHub 作成は意図的未実装）。

## Rollback

不要。失敗時の巻き戻し先は P5 再 Do（同一 plan）または次 plan 分割。

## Act / next actions

1. 本 plan を Check conditional として閉じる。
2. 次 S1: `IntakeRepository` の PostgreSQL adapter（unique + atomic inbox/outbox）。
3. 並行または直後: `fetch-canonical-issue` worker plan。
4. API HTTP handler 試験を小さな IT として追加。
