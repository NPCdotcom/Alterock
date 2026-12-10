---
title: inquiry-intake element design
status: agreed
agreed_at: "2026-12-09"
phase: P3
scope: inquiry-intake
gate: P2-passed
updated: 2026-12-09
requirements:
  - ../../requirements/inquiry-intake/要求.md
  - ../../requirements/inquiry-intake/要件.md
---

# inquiry-intake element design

> P2 合意済み（2026-12-09）。H4 program / P4 plan への引き渡し対象。

## 1. Responsibility

`inquiry-intake` は、Backlog の source event を内部の安定した inquiry へ変換し、後続 capability と GitHub collaboration record に接続する H1 capability である。

所有するもの:

- source event の受理、重複判定、状態。
- canonical source data を基にした inquiry の生成。
- inquiry processing job と外部 link の状態。
- 受理から引渡しまでの監査。

所有しないもの:

- 複数企業の登録。
- ラベルの決定。
- 文書検索と回答草案。
- 顧客への回答送信。
- Backlog / GitHub 自体のデータモデル。

## 2. Recognition objects

各 object は時点ごとの状態と制約を持つ。処理は object の内部に暗黙配置せず Factor として分離する。

### Product

登録制のプロダクト RootObject。企業内の知識ホームと任意の関連付け対象。collaboration の硬隔離壁ではない。

- Identity: `productId`
- Natural key: `tenantId:productKey`
- State: `active | inactive`
- Facts: display name, optional GitHub target override, knowledge home reference, registeredAt, registeredBy
- Constraint: 同じ tenant 内の `productKey` は一件。企業全体の Primary Product は持たない。複数を対等に active にできる

### SharePolicy

resource kind ごとの共有範囲を表す RootObject。

- Identity: `policyId`
- Natural key: `tenantId:resourceKind`
- State: `active`
- Facts: scope (`company` | `product` | `selected_products`), selected product IDs, updatedBy
- Constraint: MVP の inquiry / github_link / answer は `company` を既定とする。知識は後続 capability が消費する

### SourceRouting

Backlog project の受理可否と転送先解決を表す RootObject。

- Identity: `routingId`
- Natural key: `tenant:space:project`
- State: `active | inactive`
- Facts: optional associated productIds, GitHub routing preference (`company_default` | `product_override` | `explicit_target`), optional explicit target, bound time, actor
- Constraint: 同じ natural key の active routing は一件。AI や本文内容では作らない。associated products が空でも受理できる

### SourceEvent

Backlog 通知を一度だけ論理受理する RootObject。

- Identity: `sourceEventKey`
- State: `received | accepted | processing | retry_wait | processed | rejected | poison | cancelled`
- Facts: tenant, optional productIds, routingId, source identifiers, event type, payload hash, received time
- Constraint: 同じ `sourceEventKey` は一件

### Inquiry

回答処理の対象となる論理問い合わせ RootObject。企業内 collaboration の共有単位。

- Identity: `inquiryId`
- Natural key: `tenant:space:project:issueKey`
- State: `intake_pending | accepted | classification_pending | intake_failed`
- Facts: shareScope=company, optional productIds, snapshotted GitHub target, canonical title/body, source URL, author reference, source timestamps, schema version
- Constraint: natural key は一件。accepted 以降の shareScope / productIds / GitHub target snapshot は不変。canonical facts は取得元と取得時刻を伴う

### IntakeJob

再実行可能な処理意図 RootObject。

- Identity: `jobId`
- Idempotency key: `{jobType}:{targetId}:{generation/version}`
- State: `queued | claimed | retry_wait | succeeded | poison | cancelled`
- Facts: attempt count, next attempt, lease/version, last error category
- Constraint: 同じ idempotency key の active job は一件

### ExternalLink

内部 inquiry と外部 object の関係 RootObject。

- Identity: `linkId`
- Natural key: `provider:repository:inquiryId`
- State: `not_started | creating | reconciliation_required | linked | failed`
- Facts: provider, repository, external ID/URL, marker, last reconciliation
- Constraint: inquiry/provider/repository ごとに active link は一件

### TransitionRecord

明示的な状態変更と決定を追記する immutable record。

- Identity: `transitionId`
- Facts: object type/id, from/to, actor, reason, correlation ID, input version, timestamp
- Constraint: 更新・削除しない。retention policy による削除は別の監査 event を残す

## 3. Factors

| Factor | Input | Decision / computation | Output / side effect |
|---|---|---|---|
| `ResolveSourceRouting` | source identifiers, active routing, share/routing policy | allowlist と GitHub target の一意性を判定 | optional productIds と target、または rejection |
| `ValidateSourceEvent` | raw request, source policy, routing | schema・認証・allowlist・routing を判定 | validated event または rejection |
| `RegisterProduct` | product key, display facts, actor | 登録制約を検証 | Product |
| `DeriveSourceEventKey` | validated event | source ID または正規化 hash を計算 | stable key |
| `AcceptSourceEvent` | validated event, key | DB transaction 内で重複／新規を解決 | SourceEvent + outbox job |
| `ClaimJob` | queued job, worker identity | lease/version 競合を解決 | claimed job |
| `FetchCanonicalIssue` | source identifiers | connector を介して正本を取得 | canonical issue または typed error |
| `ResolveInquiry` | canonical issue | natural key により create/existing を解決 | Inquiry |
| `PublishInquiryAccepted` | Inquiry | schema version と outbox 一意性を検証 | `InquiryAccepted.v1` |
| `EnsureGitHubLink` | Inquiry, target config | mapping、marker、照合結果から create/reuse を決定 | ExternalLink |
| `ClassifyFailure` | typed error, attempt | retry / poison / reject を規則で決定 | next action |
| `ApplyRetryDecision` | poison job, operator command | 権限と version を検証 | retry または cancelled |

AI はいずれの Factor の決定にも使わない。文字列整形等の bulk computation を追加する場合も、その結果は一意性・状態遷移の根拠にしない。

## 4. Explicit boundaries

### Boundary A: HTTP receipt

`ResolveSourceRouting` と `ValidateSourceEvent` の成功後、`AcceptSourceEvent` が shareScope、任意の productIds、GitHub target snapshot、inbox、outbox を同一 transaction で確定する。commit 後だけ `202` を返す。

### Boundary B: Job claim

worker は lease と version を条件に job を claim する。claim できない worker は副作用を行わない。

### Boundary C: Inquiry resolution

canonical issue と natural key を用い、Inquiry、TransitionRecord、後続 outbox event を同一 transaction で確定する。

### Boundary D: External write

外部 write 前に ExternalLink を `creating` へ遷移させる。結果不明時は `reconciliation_required` とし、marker を照合するまで再作成しない。

### Boundary E: Human recovery

poison job の `retry` / `cancel` は operator command として記録し、actor、reason、対象 version が一致した場合だけ状態を変える。

## 5. Process

1. receiver が request を検証し、active routing から任意の登録プロダクト関連付けと GitHub target を解決して source event key を導出する。
2. 受理 transaction が SourceEvent と `fetch-canonical-issue` job を確定し、`202` を返す。
3. worker が job を claim し、Backlog connector から canonical issue を取得する。
4. inquiry transaction が Inquiry を create/reuse し、企業共有の shareScope と受理時 snapshot を保持したまま `InquiryAccepted.v1` と `ensure-github-link` job を outbox へ置く。
5. 後続分類 capability は `InquiryAccepted.v1` を受け取る。GitHub 障害で分類を停止させない。
6. link worker が既存 mapping と marker を照合し、必要な場合だけ GitHub Issue を作る。
7. 各 job は成功、backoff retry、poison のいずれかへ明示遷移する。

GitHub link と分類を直列依存させないことで、外部 collaboration tool の障害時も内部 inquiry の処理を継続する。UI では link 未完了を独立状態として表示する。

## 6. Ports

| Port | Direction | Responsibility |
|---|---|---|
| `BacklogWebhookReceiver` | inbound | HTTP request を validated source event へ変換 |
| `BacklogIssueReader` | outbound | source identifiers から canonical issue を取得 |
| `GitHubIssueWriter` | outbound | marker 検索、Issue 作成、取得 |
| `IntakeRepository` | outbound | SourceEvent / Inquiry / Job / Link / Transition の atomic 操作 |
| `JobPublisher` | outbound | committed outbox を queue へ配送 |
| `InquiryEventPublisher` | outbound | versioned domain event を後続へ配送 |
| `OperatorCommandHandler` | inbound | retry / cancel command を認可・適用 |

live/mock adapter は同じ port、型、error taxonomy、contract test を共有する。

## 7. Invariants

- `202` が返った source event には永続 inbox record と後続 job がある。
- 一つの Backlog issue natural key に一つの Inquiry。
- accepted inquiry は企業共有であり、任意の登録プロダクト関連付けと不変の GitHub target snapshot を持つ。
- 一つの active Backlog project routing は一件。associated products は任意で空でもよい。
- 企業全体の Primary Product は存在しない。
- 同一企業の権限利用者は、登録プロダクト関連付けの有無や違いだけで inquiry / GitHub link の参照を拒否されない。
- 一つの Inquiry/target に一つの linked GitHub Issue。
- 状態は許可遷移 command 以外から変更されない。
- external write の結果不明は「失敗」と同一視せず、reconciliation を通す。
- retry は新しい論理入力を作らず、同じ idempotency key を使う。
- unknown major schema version を処理しない。

## 8. Requirement mapping

| Design element | Requirements |
|---|---|
| Product + SharePolicy + SourceRouting | IN-FR-019〜023, IN-NFR-011 |
| SourceEvent + Acceptance boundary | IN-FR-001〜004, IN-NFR-001〜003 |
| IntakeJob + Claim/Retry | IN-FR-005, 012〜014, IN-NFR-002, 004 |
| Inquiry + resolution | IN-FR-006〜008, 017 |
| ExternalLink + reconciliation | IN-FR-009〜011 |
| TransitionRecord | IN-FR-015, IN-NFR-007〜009 |
| Ports + adapters | IN-FR-016, IN-NFR-005〜006, 010 |

## 9. Deferred to plan / later design

- Backlog event に安定した通知 ID がない場合の canonical normalization 規則。
- GitHub marker の具体形式と検索 API 制約。
- queue/outbox publisher の Azure 構成と transaction 方式。
- operator UI を MVP dashboard に含めるか、管理 API から開始するか。
- 登録プロダクト関連付けの受理後人手付与。
- 後段の複数企業共同開発に備え、Product ownership 拡張境界。
