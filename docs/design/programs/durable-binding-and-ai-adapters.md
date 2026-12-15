---
title: Durable binding + AI adapters
kind: deliberation
status: agreed
phase: P3
scope_level: H3
created: "2026-12-12"
updated: "2026-12-15"
agreed_at: "2026-12-12"
sources:
  - ../product/charter.md
  - ./linking-integration-roadmap.md
  - ../../requirements/product-mvp/要求.md
  - ../../glossary/README.md
---

# Durable binding + AI adapters

> 目的: L-Product 到達後の次スライスとして、(1) 企業ごとの連携を永続・差し替え可能にする、(2) Azure OpenAI を本線アダプタとして差す。  
> **status: agreed** — 初回実装は **B-A + A-A**。残選択肢（B-B · B-C · A-B · A-C）は棄却ではなく **後続実装として保持**。

## Goal（1 文）

企業が持つ **Tenant ↔ Backlog ↔ Product ↔ GitHub** の結びと資格情報を Postgres + Key Vault に永続し、同じ port のまま **Azure OpenAI で下書き（必要なら分類）を差し替え**できるようにする。

## Facts

- Catalog（tenant/product/allow/credential refs）は **Postgres 永続**（Wave 1 · memory はテスト用に残置）。env は bootstrap seed のみ。
- G3 live（SIKUTTAR ↔ Sikuttar）実証済み。Worker/API は `CredentialRef` → KV 解決を使用可能。
- 下書き: `ANSWER_DRAFT_COMPOSER=azure_openai|mock`。分類: `LABEL_ASSIGNER=azure_openai|catalog`（taxonomy 制約）。統合: `INQUIRY_PIPELINE=unified`（A-C）配線済 · smoke 2026-12-15。
- GitHub Org discovery / product bind · catalog snapshot import/export は Wave 2 で landed。
- Charter: Backlog/GitHub/identity/AI は **adapter 外側** · Azure OpenAI 1 系統 · prompt/model 版管理 · Key Vault。
- Linking roadmap: L3/L4/L6/L7/L8 **done** · L5 Identity は Alterbooth Azure Go 後。
- Glossary: tenant=企業境界 · product=登録制ホーム · source routing=allowlist+転送先。

## Assumptions

- 当面も **単一企業（Alterbooth）本線**でよいが、**第二テナントを設定だけで足せる形**を目標にする（SaaS オンボード UI は作らない）。
- AI はまず **人がレビューする下書き**を良くする。無人送信はしない。
- Azure OpenAI は既存 Azure サブ（personal debug または後の Alterbooth）にデプロイ可能。

## Recognition（objects）vs Factors

| Recognition（認識） | Factors（影響の原子） |
|---------------------|----------------------|
| `TenantBinding`（企業のコネクタ束） | `ResolveBinding` · `LoadCredentialRef` |
| `BacklogProjectAllow` · `GitHubTarget` · `ProductHome` | `PersistCatalog` · `RouteSourceEvent` |
| `CredentialRef`（KV 名への参照 · 秘密本体ではない） | `RotateCredential`（人+運用） |
| `ModelEndpoint` · `PromptVersion` · `DraftComposition` | `InvokeChatModel` · `ComposeAnswerDraft` · `RecordModelVersions` |
| （既存）`Inquiry` · `AnswerDraft` · `TaxonomyGeneration` | （既存）confirm / search / reflect |

クラス継承ツリーで拡張しない。catalog に名前を足し、port 実装を差し替える。

---

## Decision 1 — Durable binding（catalog + credentials）

### Options

| ID | 概要 | Pros | Cons | 扱い |
|----|------|------|------|------|
| **B-A** | Postgres に tenant / product / backlog allow / github target を正規化。秘密は KV の **名前参照のみ**を表に持つ。API で CRUD（薄い UI） | Charter・roadmap L4 と一致。multi-instance 耐性。env 依存を縮小 | スキーマ+migrate+seed が必要 | **初回実装（合意）** |
| **B-B** | 単一 JSONB `tenant_config` に全部押し込み | 実装が速い · 実験テナントの丸ごと import/export に向く | 部分更新・監査・参照整合が弱い | **後続**: 正規化表への **import/export · ブートストラップ影子**として必要になり得る（正本は B-A） |
| **B-C** | GitHub Org discovery（roadmap L3） | discovery UX · product↔repo 結線が楽 | 永続なしだと結果も消える → **B-A 後** | **後続必須**（linking L3 · B-A 完了後） |

### Agreed first wave — B-A

配信順:

1. **B1** Schema + migrate: `tenants` · `products` · `backlog_project_allows` · `connector_credential_refs`（tenant_id, kind, kv_secret_name, status）
2. **B2** Domain repository port を Postgres 実装に切替（memory はテスト用に残す）
3. **B3** Intake の allowlist / github default を **catalog 解決**に変更（env は bootstrap seed のみ）
4. **B4** Worker/API が `CredentialRef` → KV から Backlog/GitHub 秘密を解決（テナント単位）
5. **B5** 薄い管理 API/UI: product CRUD · allow 追加 · credential ref 登録（秘密値はポータル/CLI のみ）

非目標（初回）: 複数企業セルフオンボード · 共同開発 UX · 自動 repo 作成。

### Resolved defaults（Decision 1）

1. credential `kind` 初期集合: `backlog_api_key` · `backlog_webhook_secret` · `github_pat`（GitHub App は B-C / L3 近傍で追加）
2. 既存 env は migrate 時に **debug テナント初期行として一度 seed**。以降 env は bootstrap only

### Follow-on（Decision 1 · 保持）

| ID | いつ | 何をする |
|----|------|----------|
| **B-B** | B-A 運用後、テナント丸ごとコピー / オフライン seed が要るとき | JSONB（または同等）スナップショットの import/export。**正本は正規化表**のまま |
| **B-C** | B1–B5 後（linking **L3**） | Tenant↔GitHub Org/App · repo search → product bind。結果は B-A 表へ永続 |

---

## Decision 2 — Azure OpenAI adapters

### Options

| ID | 概要 | Pros | Cons | 扱い |
|----|------|------|------|------|
| **A-A** | **下書き**に AOAI。classify は当面キーワード。失敗時 mock | 利用者価値が直接見える。リスク境界が人レビュー直前 | 分類品質は後回し | **初回実装（合意）** |
| **A-B** | **分類**に AOAI。下書きは mock のまま | ラベル精度を先に上げられる | 下書き弱いまま · タクソノミ逸脱制御が要る | **後続必須**（A5 相当 · タクソノミ制約付き） |
| **A-C** | 分類+下書きを同時 LLM 化 | 「AI 製品」感 · 一回呼び出しで両面 | 失敗面が広い · 版管理・評価が重い | **後続候補**: A-A+A-B が安定してから **統合パス**として検討 |

### Agreed first wave — A-A

配信順:

1. **A1** Port: `AnswerDraftComposer`（既存 compose を実装の一つに）。`AzureOpenAIDraftComposer` を追加
2. **A2** 設定: endpoint / deployment / api version は env または tenant `CredentialRef`（最初は **環境共通 1 系統**で可）
3. **A3** 生成物へ `promptVersion` · `modelDeployment` を draft/audit に記録（Charter §B.8）
4. **A4** feature flag `ANSWER_DRAFT_COMPOSER=azure_openai|mock`（既定 mock → 検証後 azure）
5. **A5** `LabelAssigner` の LLM 実装（= **A-B の本線実装**）。active taxonomy を制約として渡し、未知ラベルは提案のみ

非目標（初回）: 無人送信 · 埋め込み本線（vector flag は別）· タクソノミ構造の自動適用。

### Resolved defaults（Decision 2）

1. 最初のデプロイ先: **mini 系**（例: `gpt-4o-mini` 相当 · 実名は Azure デプロイ時に確定）
2. プロンプト正本: **repo の版付きファイル** + 生成時に hash/version を記録

### Follow-on（Decision 2 · 保持）

| ID | いつ | 何をする |
|----|------|----------|
| **A-B** | A1–A4 後（= A5） | LLM classify · taxonomy 制約 · 未知は提案のみ。キーワード assigner はフォールバック残す |
| **A-C** | A-A と A-B が別々に安定したあと | 単一呼び出しで classify+draft。版・評価・フォールバックを A-A/A-B と同等に揃えてから |

---

## Combined delivery（合意プログラム順）

### Wave 1（今すぐ Do）

| Order | Slice | Why |
|-------|-------|-----|
| 1 | **B1–B3** catalog 永続 + intake 解決 | 柔軟性の土台 |
| 2 | **A1–A4** AOAI draft | 下書き品質 |
| 3 | **B4–B5** tenant credential + 薄い管理 UI | live を企業単位に |

並行可: B migrate 中に A の port/flag スケルトン。

### Wave 2+（後続保持 · **Go 2026-12-15**）

| Order | Slice | Maps to | Status |
|-------|-------|---------|--------|
| 4 | **A5 / A-B** LLM classify | Decision 2 follow-on | **landed** (`LABEL_ASSIGNER=azure_openai` · taxonomy-constrained) |
| 5 | **B-C / L3** GitHub Org discovery | Decision 1 follow-on · linking roadmap | **landed** (`GET /api/catalog/github/repos` · bind) |
| 6 | **B-B** JSONB import/export（任意） | 運用が求めたとき | **landed** (`GET/POST /api/catalog/snapshot`) |
| 7 | **A-C** classify+draft 統合（任意） | A-A+A-B 安定後 | **landed** (`AzureOpenAIUnifiedInquiryComposer`) |

## Risks

| Risk | Mitigation |
|------|------------|
| KV 参照遅延で worker が mock に落ちる | 明示 flag · health に composer/connector mode を出す |
| LLM が根拠なしに書く | 検索ヒット強制 · citation 必須 · 人承認維持 |
| catalog と旧 env の二重真実 | seed 後は env を「bootstrap only」と文書化 |
| コスト | mini 系 · max tokens · tenant 共通 1 deployment |
| 後続選択肢を忘れて捨てる | 本節 Follow-on + linking roadmap L3/L6 に残す |

## Sign-off

| 項目 | 選択 | 確認 |
|------|------|------|
| Decision 1 初回 | **B-A** | **agreed** 2026-12-12 |
| Decision 2 初回 | **A-A** | **agreed** 2026-12-12 |
| Wave 1 order | B1–B3 → A1–A4 → B4–B5 | **agreed** |
| 残選択肢 | B-B · B-C · A-B · A-C を **後続実装として保持**（棄却しない） | **agreed** |
