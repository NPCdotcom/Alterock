---
title: Architecture Decision Records
updated: 2026-12-10
---

# ADR

アーキテクチャ決定の正本。Skill: `doc-record`。

## 書き方

1. ファイル名: `NNNN-short-title.md`
2. frontmatter `status: proposed | accepted | superseded`
3. 起票後: 本表へ 1 行 · 必要なら [`../STATUS.md`](../STATUS.md) を更新

## Entries

| ID | Title | Status |
|----|-------|--------|
| [0001](0001-outbox-queue-async.md) | Outbox + Azure Queue を非同期の正とする | accepted |
| [0002](0002-label-search-baseline.md) | ラベル検索を基準線、ベクターは独立 feature flag | accepted |
| [0003](0003-generation-explicit-switch.md) | Knowledge generation 切替は明示境界 | accepted |
| [0004](0004-single-tenant-multi-product.md) | MVP は単一企業・複数プロダクト登録制 | accepted |
| [0005](0005-phase0-debug-account-boundary.md) | Phase 0 は AlterBooth Azure + Sikuttar 境界 | accepted |
