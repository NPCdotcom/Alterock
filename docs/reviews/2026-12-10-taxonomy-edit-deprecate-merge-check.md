---
title: Check — taxonomy edit (deprecate / merge)
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/taxonomy-edit-deprecate-merge.md
reviewed_at: "2026-12-10"
role: reviewer
---

# Check — taxonomy edit (deprecate / merge)

## Verdict

**pass**

本 S1 の Acceptance Criteria はすべて green。deprecate / merge は新 taxonomy version を発行し旧 active を retired する。ListActive と CatalogLabelAssigner は active のみ。HTTP/UI · reclassify は Out of scope。

## Evidence re-run

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 57 pass |
| `pnpm --filter @alterock/persistence test` | 29 pass |
| typecheck domain / persistence | pass（exit 0） |

## RTM（V-model）

| Layer | Left | Right | Result |
|-------|------|-------|--------|
| UAT | タクソノミ構造変更切片 | plan AC1–AC5 | pass |
| ST | PublishTaxonomyVersion | publishSuccessorCatalog | pass |
| IT | Postgres successor | postgres-taxonomy-edit.test.ts | pass |
| UT | deprecate · merge | edit-taxonomy.test.ts | pass |

## Criterion ↔ factor

| AC | Factors | Evidence | Result |
|----|---------|----------|--------|
| AC1 | DeprecateTaxonomyLabel · PublishTaxonomyVersion | version 2 · deprecated | pass |
| AC2 | MergeTaxonomyLabels · PublishTaxonomyVersion | mergedIntoKey · aliases fold | pass |
| AC3 | ListActiveTaxonomyLabels | excludes deprecated/merged | pass |
| AC4 | Deprecate/Merge | rejected unknown/non-active | pass |
| AC5 | Deprecate/Merge | already_applied | pass |

## Semantics

- 構造変更は版付き（旧 retired · 新 active）。in-place 破壊更新ではない。
- merge は recognition の統合。class 継承ではない。

## Findings

### Critical

なし。

### Warning

なし（本 plan 範囲）。

### Suggestion

1. 次: taxonomy edit API、または label-retrieval / reclassify。
2. commit（banked work）を依頼時に。
3. split / rename は別 S1。

## Spec gaps

なし（HTTP · AI 構造案 · reclassify は OOS）。

## Rollback

`publishSuccessorCatalog` / edit factors を外す。`merged_into_key` migration は任意で戻す。

## Act / next actions

1. 本 plan を Check **pass** として閉じる。
2. 推奨次: label-retrieval、taxonomy edit API、または commit。
