---
title: Knowledge generation 切替は明示境界
status: accepted
accepted_at: "2026-12-10"
created: 2026-12-10
updated: 2026-12-10
sources:
  - docs/design/product/charter.md
  - docs/requirements/product-mvp/要求.md
  - docs/glossary/README.md
---

# ADR-0003: Knowledge generation 切替は明示境界

## Context

taxonomy / prompt / model / chunker から構築する検索索引は世代（generation）を持つ。AI による保守案生成は望ましいが、本番索引の切替を自動で行うと監査・rollback が困難になる。

## Decision

- AI は保守案（draft generation の構築・reindex 等）を生成してよい。
- **本番（active）世代の activate / rollback は明示的な決定境界**を通す（人または承認済みオペレーション）。
- 検索は active generation に束縛し、draft への誤誘導を防ぐ。

## Consequences

### Positive

- 本番品質の回帰を制御できる
- 監査上「いつ・誰が・どの世代へ」が残る

### Negative / trade-offs

- 切替手順と UI/API が追加で必要
- draft と active の二重コストが発生しうる

## Facts

- `knowledge-generation-switch` / `knowledge-generation-bound-reindex` は Check 済み
- Glossary の generation 定義と一致

## Assumptions

- 世代メタデータ（prompt/model/chunker 等）は記録可能

## Open questions

- 承認ロール（知識管理者 vs 運用）の最終割り当て
