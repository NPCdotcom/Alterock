# Design

H0–H5 design artifacts. See [PROJECT_LIFECYCLE.md](../PROJECT_LIFECYCLE.md).  
現状マップ: [`../STATUS.md`](../STATUS.md)

## Current artifacts

| Level | Scope | Artifact | Status |
|---|---|---|---|
| H0 | Product | [`product/charter.md`](product/charter.md) | agreed |
| H1 | inquiry-intake | [`elements/inquiry-intake.md`](elements/inquiry-intake.md) | agreed |
| H2 | inquiry-intake pipeline | [`systems/inquiry-intake-pipeline.md`](systems/inquiry-intake-pipeline.md) | agreed |
| H4 | inquiry-intake receipt | [`programs/inquiry-intake-receipt.md`](programs/inquiry-intake-receipt.md) | agreed |
| H4 | linking roadmap | [`programs/linking-integration-roadmap.md`](programs/linking-integration-roadmap.md) | agreed · L0–L4/L6–L8 done · L5 保留 |
| H3 | durable binding + AI adapters | [`programs/durable-binding-and-ai-adapters.md`](programs/durable-binding-and-ai-adapters.md) | agreed · Wave 1/2 **landed** |
| H3 | ラベルを基にした文書の生成 | [`programs/label-documents.md`](programs/label-documents.md) | agreed · 反映済み · Sikuttar の9ラベルで公開 |
| H3 | 製品の資料の参照設定と専用ドキュメント | [`programs/product-source-access.md`](programs/product-source-access.md) | agreed · 段階1〜5 反映済み |
| H3 | 運用から学ぶ仕組み | [`programs/operational-learning.md`](programs/operational-learning.md) | agreed · 段階1〜4は反映済み · 段階5は測定済み |
| H3 | ベクトル検索の比較 | [`programs/vector-comparison.md`](programs/vector-comparison.md) | draft · 測定済み · 使い方は次の行の案へ |
| H3 | ラベルとベクトルが改善し合う仕組み | [`programs/label-vector-loop.md`](programs/label-vector-loop.md) | agreed · 段階5-2 の5つの基準を満たした、本番の形（5-3）はこれから |
| H3 | ラベルとベクトルの改善を本番に載せる設計 | [`programs/label-vector-production.md`](programs/label-vector-production.md) | draft · 段階1は反映済み、段階2は作成済み（未反映） |
| — | 定例 2026-12-17 審議 | [`programs/standup-2026-12-17-deliberation.md`](programs/standup-2026-12-17-deliberation.md) | **draft**（実装照合 · 図草稿 · レビュー器 B 実装済） |

## Gaps（意図的 · 後回し）

capability 別の深い H1–H4 本文は後回し可（地図と到達メモを優先）。

| ギャップ | 代替正本（今） |
|----------|----------------|
| label / retrieval / draft / reflection / knowledge / ops の H1–H4 | `docs/requirements/` · plans · reviews · Wave 実装 |
| L5 Identity（SWA C1 picker） | linking roadmap · Alterbooth Azure Go 後 |
| H3 frameworks 一般 | 必要になったら追記 |

実装詳細の正本は [`.agents/plans/`](../../.agents/plans/README.md) とコード。
