---
title: Alterock — documentation & capability status
status: draft
created: 2026-12-10
updated: 2026-12-12
owner: project-team
compilation_note: "docs-follow-up 2026-12-12 — L-Product+G3 · Phase0 · binding draft deferred"
---

# Alterock — 現状マップ

エージェント／人が「今どこまで合意・実装・運用に進んだか」を一枚で見るためのハブ。  
正本は各リンク先。本ファイルは索引であり、ゲート判定の代替ではない。

## 1. Control plane（いま）

| 項目 | 値 | 正本 |
|------|-----|------|
| Phase | P6 | [`project-state.yaml`](project-state.yaml) |
| Scope focus | H3 · durable binding + AI adapters（**agreed**） | [`design/programs/durable-binding-and-ai-adapters.md`](design/programs/durable-binding-and-ai-adapters.md) |
| Gate | pass（条件付き） | `gate_status` in project-state |
| 到達レイヤ | **L-Algo** · **L-Debug** · **L-Product（G1+G2）** · **G3 pass** · 企業接続前 | [`requirements/product-mvp/到達チェックリスト.md`](requirements/product-mvp/到達チェックリスト.md) |
| 次の人間判断 | Wave 1 デプロイ検証 · AOAI live flag · SWA 招待は Alterbooth Go 待ち | durable-binding agreed · project-state `conditions` |
| エージェント限界 | ライブ Azure / Backlog / GitHub セッションは人が保持 | [`operations/debug-deploy/account-boundaries.md`](operations/debug-deploy/account-boundaries.md) |

## 2. 合意済み仕様（docs）

| 層 | 成果物 | Status |
|----|--------|--------|
| H0 Charter | [`design/product/charter.md`](design/product/charter.md) | agreed |
| P1 Product MVP 要求 | [`requirements/product-mvp/要求.md`](requirements/product-mvp/要求.md) | agreed |
| MVP 到達判定 | [`requirements/product-mvp/到達チェックリスト.md`](requirements/product-mvp/到達チェックリスト.md) | G1–G3 pass · L-Product agreed |
| P1–P2 inquiry-intake | [`requirements/inquiry-intake/`](requirements/inquiry-intake/) | agreed |
| H1–H4 intake 設計 | [`design/`](design/README.md) | agreed |
| H4 linking roadmap | [`design/programs/linking-integration-roadmap.md`](design/programs/linking-integration-roadmap.md) | agreed |
| H3 binding + AI | [`design/programs/durable-binding-and-ai-adapters.md`](design/programs/durable-binding-and-ai-adapters.md) | **agreed**（Wave 1 B-A+A-A · 残 B-B/B-C/A-B/A-C 保持） |
| Ops Phase 0 | [`operations/debug-deploy/`](operations/debug-deploy/) | agreed · 実装到達あり |
| ADR | [`adr/`](adr/README.md) | accepted ×5 |
| Glossary | [`glossary/README.md`](glossary/README.md) | プロジェクト語彙あり |

## 3. Capability × 実装到達

優先度は [`requirements/product-mvp/要求.md`](requirements/product-mvp/要求.md) §5。  
証拠は [`reviews/`](reviews/README.md) と到達チェックリスト。

| Capability | MVP 優先 | コード到達（要約） | 証拠 |
|------------|----------|--------------------|------|
| `product-scope` | Must | tenant/product catalog seed · API。**永続化は未**（in-memory） | [tenant-product-catalog-seed](reviews/2026-12-10-tenant-product-catalog-seed-check.md) |
| `inquiry-intake` | Must | accept〜outbox〜Queue〜worker · Azure Postgres/Queue · live webhook | Phase0 + intake reviews |
| `label-catalog-and-classification` | Must | seed · confirm · API/UI · deprecate/merge | taxonomy / label reviews |
| `label-retrieval` | Must | ラベル検索 + HTTP API（ベクター未） | label-retrieval-* |
| `answer-draft-and-review` | Must | 生成/レビュー + API/UI（**composer はまだ mock**） | answer-draft-* · G1 |
| `answer-reflection` | Must | Backlog/GitHub 反映 + API/UI · **live 経路 G3** | answer-reflection-* · G3 |
| `knowledge-maintenance` | Must | generation switch / bound reindex | knowledge-generation-* |
| `audit-and-operations` | Must | inquiry 単位 audit | audit-* · G1.8 |
| `operations-dashboard` | Should | list / retry / cancel · SWA 認可 | ops reviews · G2 |
| `vector-retrieval-experiment` | Could | 未着手 | — |
| Won't 系 | Won't | 対象外 | — |

### レイヤ読み方

| レイヤ | 状態 | メモ |
|--------|------|------|
| L-Algo | 到達 | ローカル Must/Should Do+Check |
| L-Debug（Phase 0） | 到達 | 0a–0e 相当の観測あり（personal Azure） |
| L-Product | 到達 | G1+G2 · gate_keeper 2026-12-12 |
| G3 live connectors | pass | Backlog SIKUTTAR · GitHub Sikuttar · KV |
| 企業接続（Alterbooth Azure） | **前** | SWA 招待保留 · binding 永続は次スライス |

## 4. Phase 0 / 運用ドキュメント

| Doc | 役割 |
|-----|------|
| [`operations/debug-deploy/phase0-roadmap.md`](operations/debug-deploy/phase0-roadmap.md) | Phase 0 合意ロードマップ |
| [`operations/debug-deploy/azure-dev-personal.md`](operations/debug-deploy/azure-dev-personal.md) | 当面サブ `alterock-dev-personal` |
| [`operations/debug-deploy/account-boundaries.md`](operations/debug-deploy/account-boundaries.md) | アカウント・秘密・代理人限界 |
| [`adr/0005-phase0-debug-account-boundary.md`](adr/0005-phase0-debug-account-boundary.md) | 境界 ADR（personal → 後で AlterBooth 移設） |

Phase 0 Check 例: [host-wiring](reviews/2026-12-10-phase0b-host-wiring-check.md) · [postgres-enable](reviews/2026-12-10-postgres-enable-check.md) · [live-webhook](reviews/2026-12-10-phase0d-live-webhook-check.md) · [ops-inquiry](reviews/2026-12-10-phase0d-ops-inquiry-check.md)

## 5. ドキュメント健全性 / 後回し

| 項目 | 状態 |
|------|------|
| ハブ · STATUS · INDEX · reviews 索引 | 本追従で同期 |
| 到達チェックリスト §0 と §5 の矛盾 | 本追従で解消（L-Product 到達） |
| ADR 0001–0005 | 維持 |
| **設計ギャップ（後回し）** | 下記 §6。本文の新規 H1–H4 は今ターン書かない |

## 6. 設計ギャップ（意図的に後回し）

ユーザー指示（2026-12-12）: 未記載の設計は後からでよい。追従は地図と到達の充足を優先。

| ギャップ | 現状 | 後でやること |
|----------|------|----------------|
| Wave 1 実装（B1–B5 · A1–A4） | **コード着手済**（catalog Postgres · intake 解決 · AOAI composer · credential refs API） | デプロイ検証 · flag 切替 |
| Wave 2+ B-B/B-C/A-B/A-C | 文書上保持（棄却しない） | L7/L3/L8 等で切片化 |
| label/retrieval/draft/reflection/knowledge の H1–H4 | 要求 + algorithm plan で先行 | 必要になったら design-record |
| product-scope 共有設定 UI | 境界のみ | 企業接続後 |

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
4. [`design/programs/durable-binding-and-ai-adapters.md`](design/programs/durable-binding-and-ai-adapters.md)（agreed · Wave 1 Do）
5. [`operations/debug-deploy/`](operations/debug-deploy/)
6. 必要なら capability の review / plan
