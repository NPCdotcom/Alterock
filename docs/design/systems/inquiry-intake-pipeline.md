---
title: inquiry-intake pipeline system design
status: agreed
agreed_at: "2026-12-09"
phase: P3
scope: inquiry-intake
gate: P2-passed
updated: 2026-12-09
elements:
  - ../elements/inquiry-intake.md
requirements:
  - ../../requirements/inquiry-intake/要件.md
---

# inquiry-intake pipeline system design

> P2 合意済み（2026-12-09）。企業接続値は設定に隔離し、mock/live adapter の交換可能性を保つ。

## 1. System boundary

本 system は Backlog Webhook endpoint から `InquiryAccepted.v1` と GitHub Issue link までを担う。

### Runtime components

| Component | Workspace target | Role |
|---|---|---|
| Intake API | `apps/api` | Webhook 検証、受理 transaction、receipt response |
| Intake worker | `apps/worker` | canonical fetch、inquiry resolution、GitHub link、retry/reconciliation |
| Domain | `packages/domain` | object state、invariant、transition command、failure decision |
| Contracts | `packages/contracts` | HTTP/event schema と version |
| Connectors | `packages/connectors` | Backlog/GitHub port、mock/live adapter、typed errors |
| Persistence adapter | `apps/api` / `apps/worker` infrastructure | transaction、unique constraint、lease、outbox |
| Operations UI/API | `apps/web` / `apps/api` | 状態照会、poison retry/cancel |

### External dependencies

- Backlog Webhook / API
- PostgreSQL
- Azure Queue Storage
- GitHub API
- secrets/configuration provider
- metric/log/trace backend

## 2. Data model

論理 schema。物理名・型は実装計画で確定する。

| Store object | Required uniqueness | Mutable fields |
|---|---|---|
| `products` | `(tenant_id, product_key)` | state, optional GitHub override, display name, registration metadata |
| `share_policies` | `(tenant_id, resource_kind)` | scope, selected products, version |
| `source_routings` | `(tenant_id, space_key, project_key)` where active | optional productIds, routing preference, optional explicit target, version |
| `intake_events` | `source_event_key` | state, optional productIds, routingId, attempt summary, error category, version |
| `inquiries` | `(tenant_id, space_key, project_key, issue_key)` | canonical snapshot, state, source revision, version。`share_scope`、任意の `product_ids`、GitHub target は accepted 後に不変 |
| `intake_jobs` | `idempotency_key` | state, attempts, next_attempt_at, lease, error, version |
| `external_links` | `(provider, target, inquiry_id)` | state, external ID/URL, reconciliation time, version |
| `outbox_events` | `(event_type, aggregate_id, generation)` | delivery state, attempts |
| `transition_records` | `transition_id` | none |

受信 raw payload は障害解析に必要な最小期間だけ暗号化して保持し、canonical inquiry 本文と別 policy で削除できるようにする。

## 3. Processing lanes

### Lane 1: Receive

1. Intake API が size/content-type/schema/source policy を検証する。
2. active な source routing を参照し、allowlist 外なら `403`、GitHub target を一意に決められないなら `409` を返す。
3. `sourceEventKey`、`correlationId`、任意の `productIds`、設定解決した GitHub target を導出する。
4. transaction 内で routing snapshot、`shareScope=company`、`intake_events`、fetch job の outbox を insert する。
5. unique conflict は既存 receipt を読み `duplicate` として返す。
6. commit 後に `202` を返す。

この lane では Backlog/GitHub API、AI、queue への直接送信を行わない。

### Lane 2: Outbox relay

1. relay が未配送 outbox row を lease する。
2. Azure Queue へ `jobId` と schema version を送る。
3. queue accepted 後に outbox を delivered とする。
4. 結果不明時は同じ message を再送できる。consumer 側の idempotency で収束させる。

### Lane 3: Canonicalize

1. worker が job lease/version を確保する。
2. Backlog adapter が issue を取得する。
3. domain が issue natural key と normalized snapshot を検証する。
4. transaction 内で inquiry を create/update する。shareScope、任意の productIds、GitHub target は受理時の snapshot を使い、現在の設定変更では上書きしない。transition と `InquiryAccepted.v1` outbox を同じ transaction で確定する。
5. `ensure-github-link` job を同じ transaction で発行する。

MVP の課題更新 event は対象外のため、既存 inquiry の canonical snapshot を webhook だけで上書きしない。

### Lane 4: GitHub link

1. mapping が `linked` なら no-op success。
2. `creating` / `reconciliation_required` なら marker で既存 Issue を検索する。
3. 発見時は mapping を link する。
4. 未発見かつ create が許可された時だけ、inquiry に保存された GitHub target snapshot の repository へ Issue を作る。企業共有 repository でも inquiry 単位の一意性は保つ。
5. create response の ID/URL を mapping と transition に保存する。
6. timeout 等で結果不明なら `reconciliation_required` とし、新規 create を直ちに再実行しない。

## 4. Transaction and consistency

| Boundary | Atomic facts | Not atomic with |
|---|---|---|
| Receipt transaction | inbox event + fetch outbox + transition | HTTP response, queue delivery |
| Inquiry transaction | inquiry + accepted event outbox + link job outbox + transition | Backlog API read |
| Link prepare transaction | ExternalLink `creating` + attempt record | GitHub API write |
| Link finalize transaction | external ID/URL + `linked` transition | GitHub API write |
| Operator transaction | authorized decision + job state + transition | subsequent queue delivery |

DB と外部 API を分散 transaction にしない。結果不明を状態として表し、reconciliation で因果関係を解決する。

## 5. Concurrency control

- Natural key と idempotency key は DB unique constraint を最終防衛線とする。
- state transition は `WHERE id=? AND version=? AND state IN (...)` の compare-and-swap で行う。
- queue message は object 本文ではなく `jobId` を運び、worker は最新状態を DB から読む。
- lease には期限を持たせ、crash 後に別 worker が同じ job を再開できる。
- unique/version conflict は domain error `conflict` として最新状態を再読込し、成功済みなら no-op success へ収束させる。

## 6. Connector policy

### Backlog

- Webhook payload は trigger hint。
- canonical title/body/author/source URL は認証済み API read から得る。
- API key / OAuth 2.0 は adapter 設定で差し替える。
- rate limit、401/403、404、5xx、timeout を共通 error taxonomy へ変換する。

### GitHub

- inquiry marker を Issue body の machine-readable block と label の両方またはいずれかに保存する。
- connector は `findByMarker`, `create`, `get` を提供する。
- repository、template、initial labels は設定で差し替える。推奨既定は企業共有 repository。プロダクト上書きや明示 target も可。実行時は inquiry に保存した target snapshot を使う。
- body には必要最小限の問い合わせ情報だけを含め、機密 classification が確定するまで無制限に複製しない。

### Mock

- 固定成功だけでなく timeout、429、5xx、結果不明、重複検索を注入できる。
- live と同じ contract test を通す。
- fixture に実顧客の本文・secret を含めない。

## 7. Retry and poison

- retryable: timeout、429、5xx、一時的 DB/queue 障害。
- non-retryable: schema 不正、allowlist 不一致、未知 major schema。
- conditional: 401/403、404、設定不整合は短期 retry せず poison。
- backoff は jitter 付き exponential。Azure Queue の visibility timeout と job の `nextAttemptAt` を整合させる。
- 最大 5 回は仮決定。変更しても job schema を変えない。
- poison queue は診断用 transport であり、正本状態は DB の job/transition record とする。

## 8. Security and privacy

- Webhook は source policy、endpoint secret/network control、project allowlist を組み合わせる。
- Backlog 側で署名を検証できない場合も payload を正本扱いせず、API read と allowlist で信頼境界を作る。
- secret は環境／secret provider から注入し、log、DB payload、queue message に含めない。
- log は ID、category、duration を中心とし、title/body/author を既定で redact する。
- operator command は認証・認可し、actor と reason を監査する。
- retention worker は object 種別ごとの期限で削除し、削除 event を監査へ残す。

## 9. Observability

### Correlation

`correlationId` を HTTP receipt、event、job、connector call、transition、metric exemplar に伝播する。

### Metrics

- `intake_received_total{result}`
- `intake_duplicate_total`
- `intake_receipt_duration_ms`
- `intake_job_lag_seconds{type}`
- `intake_job_attempts{type,result}`
- `intake_poison_total{type,category}`
- `intake_external_duration_ms{provider,operation}`
- `intake_link_reconciliation_total{result}`

tenant、issue key、本文等の高 cardinality / sensitive 値を metric label にしない。

### Alerts

- poison の新規発生。
- queue lag の継続超過。
- receipt 5xx / latency の継続超過。
- Backlog/GitHub credential error。
- reconciliation_required の長期滞留。

閾値は実トラフィック計測後に確定する。

## 10. Verification slices

1. Contract: webhook、`InquiryAccepted.v1`、connector error taxonomy。
2. Persistence: unique constraint、atomic inbox/outbox、version transition。
3. Worker: restart、duplicate delivery、lease expiry、backoff、poison。
4. External outcome: create success、timeout-before-write、timeout-after-write、marker reconciliation。
5. End-to-end mock: receipt から inquiry / link 完了まで。登録プロダクトが複数でも企業共有で追跡できること、未関連付け inquiry を受理できること、企業共有 repository でも inquiry が重複しないことを確認する。
6. Security: allowlist、secret/log redaction、operator authorization。
7. Performance: receipt p95、20 並行 duplicate、queue recovery。

## 11. Build gate

実装計画へ進む前に、P2 review gate に加えて次を合意する。

- PostgreSQL と Azure Queue を MVP の durable store / transport とすること。
- outbox relay の実行形態。
- Backlog Webhook の実際の payload fixture。
- GitHub marker 形式と、設定可能な repository routing（推奨既定は企業共有）。
- operations dashboard 前に管理 API で retry/cancel を提供するか。
- 後段の複数企業共同開発に備え、Product ownership を tenant 固定から拡張できる境界。
