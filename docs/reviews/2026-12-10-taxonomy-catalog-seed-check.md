---
title: Check — taxonomy catalog seed (home)
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/taxonomy-catalog-seed.md
reviewed_at: "2026-12-10"
role: reviewer
---

# Check — taxonomy catalog seed (home)

## Verdict

**pass**

本 S1 の Acceptance Criteria はすべて green。ホーム単位の初期タクソノミを版付きで Ensure し、`CatalogLabelAssigner` が catalog 上の active ラベルだけを候補付与する。人確定 UI / AI 構造変更 / generation 切替は Out of scope。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 47 pass |
| `pnpm --filter @alterock/persistence test` | 27 pass |
| `pnpm --filter @alterock/worker test` | 5 pass |
| typecheck domain / persistence / worker | pass（exit 0） |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | label-catalog MVP（catalog 切片） | plan AC1–AC5 | pass |
| ST | classify ← catalog assigner | worker classifyQueue default | pass |
| IT | Postgres taxonomy | postgres-taxonomy-repository.test.ts | pass |
| UT | Ensure · ListActive · CatalogLabelAssigner | domain taxonomy tests | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | EnsureTaxonomyCatalog | seed labels · active version | pass |
| AC2 | EnsureTaxonomyCatalog | second Ensure → existing | pass |
| AC3 | ListActiveTaxonomyLabels | active only | pass |
| AC4 | AssignInquiryLabelsFromCatalog | hint match · catalog keys only | pass |
| AC5 | （worker） | CatalogLabelAssigner path | pass |

## Semantics

- Taxonomy は版付き recognition（home · version · label）。class 継承に押し込めていない。
- Assign は catalog を読む factor。MockLabelAssigner は残置（試験・比較用）で哲学核ではない。

## Findings

### Critical

なし。

### Warning

なし（本 plan 範囲）。

### Suggestion

1. 次: 人確定（proposed→confirmed）、または taxonomy 編集（deprecate/merge）。
2. product home（`productIds[0]`）向け seed の運用手順を docs 化。
3. commit（inquiry-intake + classify + taxonomy）を依頼時に。

## Spec gaps

なし（人確定 UI · AI 構造変更 · share policy UI は OOS）。

## Rollback

taxonomy tables migration を戻す · worker assigner を MockLabelAssigner に戻す。

## Act / next actions

1. 本 plan を Check **pass** として閉じる。
2. 推奨次: human confirmation S1、または未コミット成果の commit。
