---
title: Alterock — documentation & capability status
status: draft
created: 2026-12-10
updated: 2026-12-10
owner: project-team
compilation_note: "docs-finish — plan FM sync + ADR-0001..0005"
---

# Alterock — 現状マップ

エージェント／人が「今どこまで合意・実装・運用に進んだか」を一枚で見るためのハブ。  
正本は各リンク先。本ファイルは索引であり、ゲート判定の代替ではない。

## 1. Control plane（いま）

| 項目 | 値 | 正本 |
|------|-----|------|
| Phase | P6 | [`project-state.yaml`](project-state.yaml) |
| Scope focus | H3 · Phase 0 debug-deploy | [`operations/debug-deploy/phase0-roadmap.md`](operations/debug-deploy/phase0-roadmap.md) |
| Gate | pass（条件付き） | `gate_status` in project-state |
| 次の人間判断 | O-2 Backlog space/project · O-3 GitHub 転送先（Sikuttar 推奨） | Phase 0 roadmap |
| エージェント限界 | ライブ Azure / Backlog / GitHub セッションは未保持 | [`operations/debug-deploy/account-boundaries.md`](operations/debug-deploy/account-boundaries.md) |

## 2. 合意済み仕様（docs）

| 層 | 成果物 | Status |
|----|--------|--------|
| H0 Charter | [`design/product/charter.md`](design/product/charter.md) | agreed |
| P1 Product MVP 要求 | [`requirements/product-mvp/要求.md`](requirements/product-mvp/要求.md) | agreed |
| P1–P2 inquiry-intake | [`requirements/inquiry-intake/`](requirements/inquiry-intake/) | agreed |
| H1–H4 intake 設計 | [`design/`](design/README.md) | agreed |
| Ops Phase 0 | [`operations/debug-deploy/`](operations/debug-deploy/) | agreed |
| ADR | [`adr/`](adr/README.md) | accepted ×5（0001–0005） |
| Glossary | [`glossary/README.md`](glossary/README.md) | プロジェクト語彙あり |

## 3. Capability × 実装到達

優先度・完了境界の定義は [`requirements/product-mvp/要求.md`](requirements/product-mvp/要求.md) §5。  
「コード到達」は `.agents/plans/algorithms/` + [`reviews/`](reviews/README.md) の Check 記録から要約。

| Capability | MVP 優先 | コード到達（要約） | 主な plan / review |
|------------|----------|--------------------|--------------------|
| `product-scope` | Must | 横断制約として intake 以降に織込。独立 UI/設定面は未完 | 要求・設計に境界あり |
| `inquiry-intake` | Must | 受理〜outbox〜Queue〜classify 入口までローカル/契約テストで一通り | intake-* plans · 対応 reviews |
| `label-catalog-and-classification` | Must | カタログ seed · 候補付与 · 人確定 · API/薄い UI · deprecate/merge | taxonomy-* · inquiry-label-* · classify-apply |
| `label-retrieval` | Must | ラベル検索 + HTTP API（ベクターは未） | label-retrieval-* |
| `answer-draft-and-review` | Must | 生成/レビュー + API + 薄い UI（mock composer） | answer-draft-* |
| `answer-reflection` | Must | Backlog / GitHub 反映 + API + UI（コネクタは mock 起点） | answer-reflection-* |
| `knowledge-maintenance` | Must | generation ensure/activate/rollback · generation-bound reindex | knowledge-generation-* |
| `audit-and-operations` | Must | inquiry 単位 append/list/emit | audit-append-list-by-inquiry |
| `operations-dashboard` | Should | 一覧・poison retry · cancel | operations-dashboard-* · cancel-poison |
| `vector-retrieval-experiment` | Could | 未着手 | — |
| `multi-tenant-onboarding` 他 Won't | Won't | 対象外 | — |

### 読み方

- **ローカル MVP 能力鎖**: 上記 Must/Should のアルゴリズム単位はほぼ Do+Check 記録あり（2026-12-09〜10）。
- **本番デバッグ到達（Phase 0）**: Azure 上で見える・webhook 1 件が次の主戦場。Bicep / 実アカウント設定は未。
- **Plan frontmatter**: Check 済み algorithm plan は `status: checked` に同期済み（2026-12-10 docs-finish）。

## 4. ドキュメント健全性

| 観察 | 状態 |
|------|------|
| 製品ハブ / STATUS / reviews 索引 / docs INDEX | 整備済み |
| ADR 0001–0005 | 起票済み（accepted） |
| requirements `_example` リンク | 修正済み |
| plans 索引 | Check 同期済み |

## 5. ADR（accepted）

| ID | Title |
|----|-------|
| [0001](adr/0001-outbox-queue-async.md) | Outbox + Azure Queue を非同期の正とする |
| [0002](adr/0002-label-search-baseline.md) | ラベル検索を基準線、ベクターは独立 feature flag |
| [0003](adr/0003-generation-explicit-switch.md) | Knowledge generation 切替は明示境界 |
| [0004](adr/0004-single-tenant-multi-product.md) | MVP は単一企業・複数プロダクト登録制 |
| [0005](adr/0005-phase0-debug-account-boundary.md) | Phase 0 は AlterBooth Azure + Sikuttar 境界 |

## 6. 次に読む順番（新規参加者）

1. [`design/product/charter.md`](design/product/charter.md)
2. 本 STATUS
3. [`requirements/product-mvp/要求.md`](requirements/product-mvp/要求.md) §5
4. [`operations/debug-deploy/`](operations/debug-deploy/)（いまの運用焦点）
5. 必要 capability の requirements / design / plan / review
