---
title: ラベル検索を基準線、ベクターは独立 feature flag
status: accepted
accepted_at: "2026-12-10"
created: 2026-12-10
updated: 2026-12-10
sources:
  - docs/design/product/charter.md
  - docs/requirements/product-mvp/要求.md
---

# ADR-0002: ラベル検索を基準線、ベクターは独立 feature flag

## Context

検索品質と費用・遅延を同時に最適化する必要がある。ベクター検索を最初から必須にすると、索引保守・評価・コストの未確定要素が MVP を止める。

## Decision

- **ラベル検索を MVP の基準線（default on）**とする。
- **ベクター検索は独立経路**とし、feature flag で有効化・比較評価できる形に留める（初期は off 可）。
- 採否は評価記録に基づき、コード分岐を増やしすぎない。

## Consequences

### Positive

- ラベル確定フローと retrieval を先に安定化できる
- ベクター導入を品質・費用データで判断できる

### Negative / trade-offs

- ラベル品質が検索品質の上限を決める
- 二系統の観測・評価ハーネスが後で必要

## Facts

- Charter / PR-10 でラベル基準線 + ベクター比較が合意済み
- `label-retrieval` は Check 済み；`vector-retrieval-experiment` は Could / 未着手

## Assumptions

- pgvector はスキーマ上導入可能だが、ランタイム既定は off でよい

## Open questions

- ベクター実験の最初の評価セットと成功閾値
