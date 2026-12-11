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
| H4 | linking roadmap | [`programs/linking-integration-roadmap.md`](programs/linking-integration-roadmap.md) | agreed |
| H3 | durable binding + AI adapters | [`programs/durable-binding-and-ai-adapters.md`](programs/durable-binding-and-ai-adapters.md) | **agreed**（初回 B-A+A-A · 残選択肢は後続保持） |

## Gaps（意図的 · 後回し）

2026-12-12: ドキュメント追従は STATUS / 到達 / 索引を優先。**以下の設計本文は後から**でよい。

| ギャップ | 代替正本（今） |
|----------|----------------|
| label / retrieval / draft / reflection / knowledge / ops の H1–H4 | `docs/requirements/` · `.agents/plans/algorithms/` · `docs/reviews/` |
| Catalog Postgres 永続 · AOAI adapter の実装切片 | [`programs/durable-binding-and-ai-adapters.md`](programs/durable-binding-and-ai-adapters.md)（agreed · Wave 1 Do） |
| H3 frameworks 一般 | 必要になったら追記 |

実装詳細の正本は [`.agents/plans/`](../../.agents/plans/README.md) とコード。
