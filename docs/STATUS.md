---
title: Alterock — documentation & capability status
status: draft
created: 2026-12-10
updated: 2026-12-17
owner: project-team
compilation_note: "2026-12-17 — SWA invite-lock · review workspace live · approved Q&A promote to knowledge"
---

# Alterock — 現状マップ

エージェント／人が「今どこまで合意・実装・運用に進んだか」を一枚で見るためのハブ。  
正本は各リンク先。本ファイルは索引であり、ゲート判定の代替ではない。

## 1. Control plane（いま）

| 項目 | 値 | 正本 |
|------|-----|------|
| Phase | P6 | [`project-state.yaml`](project-state.yaml) |
| Scope focus | H3 · durable binding + AI adapters（**agreed · Wave 1/2 landed**） | [`design/programs/durable-binding-and-ai-adapters.md`](design/programs/durable-binding-and-ai-adapters.md) |
| Gate | pass（条件付き） | `gate_status` in project-state |
| 到達レイヤ | **L-Algo** · **L-Debug** · **L-Product（G1+G2）** · **G3** · Wave 1/2 コード到達 | [`requirements/product-mvp/到達チェックリスト.md`](requirements/product-mvp/到達チェックリスト.md) |
| 次の人間判断 | 招待 3 名の受諾 · Alterbooth Azure Go · L5 Identity · orphaned Functions | project-state `conditions` · [定例 draft](design/programs/standup-2026-12-17-deliberation.md) |
| エージェント限界 | ライブ Azure / Backlog / GitHub セッションは人が保持 | [`operations/debug-deploy/account-boundaries.md`](operations/debug-deploy/account-boundaries.md) |

## 2. 合意済み仕様（docs）

| 層 | 成果物 | Status |
|----|--------|--------|
| H0 Charter | [`design/product/charter.md`](design/product/charter.md) | agreed |
| P1 Product MVP 要求 | [`requirements/product-mvp/要求.md`](requirements/product-mvp/要求.md) | agreed |
| MVP 到達判定 | [`requirements/product-mvp/到達チェックリスト.md`](requirements/product-mvp/到達チェックリスト.md) | G1–G3 pass · L-Product agreed |
| P1–P2 inquiry-intake | [`requirements/inquiry-intake/`](requirements/inquiry-intake/) | agreed |
| H1–H4 intake 設計 | [`design/`](design/README.md) | agreed |
| H4 linking roadmap | [`design/programs/linking-integration-roadmap.md`](design/programs/linking-integration-roadmap.md) | agreed · L0–L4/L6–L8 **done** · L5 保留 |
| H3 binding + AI | [`design/programs/durable-binding-and-ai-adapters.md`](design/programs/durable-binding-and-ai-adapters.md) | agreed · Wave 1+2 **landed** |
| 定例 2026-12-17 | [`design/programs/standup-2026-12-17-deliberation.md`](design/programs/standup-2026-12-17-deliberation.md) | **draft**（実装照合 · レビュー器 B 実装） |
| Ops Phase 0 | [`operations/debug-deploy/`](operations/debug-deploy/) | agreed · L-Debug 到達 |
| ADR | [`adr/`](adr/README.md) | accepted ×5 |
| Glossary | [`glossary/README.md`](glossary/README.md) | プロジェクト語彙あり |

## 3. Capability × 実装到達

優先度は [`requirements/product-mvp/要求.md`](requirements/product-mvp/要求.md) §5。  
証拠は [`reviews/`](reviews/README.md) · commits · Wave smoke。

| Capability | MVP 優先 | コード到達（要約） | 証拠 |
|------------|----------|--------------------|------|
| `product-scope` | Must | **Postgres catalog** · allow/credential refs · snapshot import/export · GitHub org discovery/bind | Wave 1/2 · [wave note](reviews/2026-12-15-wave1-wave2-binding-ai-check.md) |
| `inquiry-intake` | Must | accept〜outbox〜Queue〜worker · catalog 解決 · live webhook | Phase0 + intake reviews |
| `label-catalog-and-classification` | Must | seed/confirm/API · **`LABEL_ASSIGNER=azure_openai`**（taxonomy 制約 · 過去 Q&A ヒント統合 · **`reclassify` worker/HTTP**） | taxonomy reviews · Wave 2 · [label hints](reviews/2026-12-19-label-hints-from-past-qa-check.md) · [reclassify](reviews/2026-12-19-reclassify-inquiry-job-check.md) |
| `label-retrieval` | Must | ラベル検索 + HTTP API（ベクター未）· 承認 Q&A 昇格文書も検索対象 | label-retrieval-* · [promote](reviews/2026-12-17-promote-approved-qa-check.md) |
| `answer-draft-and-review` | Must | API/UI · **`ANSWER_DRAFT_COMPOSER=azure_openai`** · **`INQUIRY_PIPELINE=unified`** 配線済 · **レビュー器**（一覧選択→質問+草案→編集→承認）· **承認時に Q&A を知識化** · SWA 反映済 | answer-draft-* · Wave 1/2 · `d018553` · [vessel](reviews/2026-12-17-review-workspace-vessel-check.md) · [promote](reviews/2026-12-17-promote-approved-qa-check.md) |
| `answer-reflection` | Must | Backlog/GitHub 反映 · live 経路 G3 | answer-reflection-* · G3 |
| `knowledge-maintenance` | Must | generation switch / bound reindex · **保守 HTTP** · debug 知識シード · **承認 Q&A 昇格**（approve / POST promote-knowledge） | knowledge-generation-* · [HTTP](reviews/2026-12-17-knowledge-maintenance-http-check.md) · [promote](reviews/2026-12-17-promote-approved-qa-check.md) |
| `audit-and-operations` | Must | inquiry 単位 audit | audit-* · G1.8 |
| `operations-dashboard` | Should | list / retry / cancel · SWA **招待ロール限定** · catalog 管理 | ops reviews · G2 · [invite lock](reviews/2026-12-17-swa-invite-lock-check.md) |
| `vector-retrieval-experiment` | Could | 未着手 | — |
| Won't 系 | Won't | 対象外 | — |

### レイヤ / Wave 読み方

| レイヤ | 状態 | メモ |
|--------|------|------|
| L-Algo | 到達 | ローカル Must/Should Do+Check |
| L-Debug（Phase 0） | 到達 | personal Azure · webhook→ops |
| L-Product | 到達 | G1+G2 · 2026-12-12 |
| G3 live connectors | pass | Backlog SIKUTTAR · GitHub Sikuttar · KV |
| **Wave 1**（B-A + A-A） | **landed** | catalog Postgres · AOAI draft · credential refs（`fbf78e3`） |
| **Wave 2**（A-B · B-C · B-B · A-C） | **landed** | classify · GitHub discovery · snapshot · unified（`e8d2f55` + smoke） |
| 企業接続（Alterbooth Azure） | **前** | L5 identity 後 · **SWA は開発メンバー招待制（2026-12-17）** |

## 4. Phase 0 / 運用ドキュメント

| Doc | 役割 |
|-----|------|
| [`operations/debug-deploy/phase0-roadmap.md`](operations/debug-deploy/phase0-roadmap.md) | Phase 0 合意ロードマップ |
| [`operations/debug-deploy/azure-dev-personal.md`](operations/debug-deploy/azure-dev-personal.md) | 当面サブ `alterock-dev-personal` |
| [`operations/debug-deploy/account-boundaries.md`](operations/debug-deploy/account-boundaries.md) | アカウント・秘密・代理人限界 |
| [`adr/0005-phase0-debug-account-boundary.md`](adr/0005-phase0-debug-account-boundary.md) | 境界 ADR（personal → AlterBooth 移設可） |

## 5. ドキュメント健全性

| 項目 | 状態 |
|------|------|
| STATUS / README / project-state | 2026-12-17 追従（招待ロック · レビュー器 SWA 反映 · Wiki 共有） |
| 共有面 | [Wiki](https://github.com/NPCdotcom/Alterock/wiki) · 原稿 [`share/`](share/) · 正本は本 docs · Wiki は追従 |
| linking · durable-binding | Wave 2 done 反映 |
| reviews 索引 | 招待ロック · レビュー器 note |
| 設計ギャップ（capability H1–H4） | 後回し維持（§6） |

## 6. 設計ギャップ（意図的に後回し）

深い H1–H4 本文の新規作成は今も後回し（docs 地図の充足を優先）。

| ギャップ | 現状 | 後でやること |
|----------|------|----------------|
| label/retrieval/draft/reflection/knowledge の H1–H4 | 要求 + plan + Wave 実装で先行 | 必要時に design-record |
| L5 Identity binding（SWA C1 picker） | linking 上 **Alterbooth Go 後** | 企業接続時 |
| product-scope 共有設定 UI | 境界のみ | 企業接続後 |
| vector retrieval | Could · 未着手 | 実験枠 |

## 7. ADR（accepted）

| ID | Title |
|----|-------|
| [0001](adr/0001-outbox-queue-async.md) | Outbox + Azure Queue を非同期の正とする |
| [0002](adr/0002-label-search-baseline.md) | ラベル検索を基準線、ベクターは独立 feature flag |
| [0003](adr/0003-generation-explicit-switch.md) | Knowledge generation 切替は明示境界 |
| [0004](adr/0004-single-tenant-multi-product.md) | MVP は単一企業・複数プロダクト登録制 |
| [0005](adr/0005-phase0-debug-account-boundary.md) | Phase 0 境界（personal → AlterBooth 移設可） |

## 8. 次に読む順番

1. [`design/product/charter.md`](design/product/charter.md)
2. 本 STATUS
3. [`requirements/product-mvp/到達チェックリスト.md`](requirements/product-mvp/到達チェックリスト.md)
4. [`design/programs/durable-binding-and-ai-adapters.md`](design/programs/durable-binding-and-ai-adapters.md)（Wave 1/2）
5. [`design/programs/standup-2026-12-17-deliberation.md`](design/programs/standup-2026-12-17-deliberation.md)（定例照合 · 器）
6. [`design/programs/linking-integration-roadmap.md`](design/programs/linking-integration-roadmap.md)
7. [`operations/debug-deploy/`](operations/debug-deploy/)
