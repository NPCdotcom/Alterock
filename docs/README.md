---
title: Alterock project documentation
updated: 2026-12-10
---

# Alterock — プロジェクトドキュメント

製品ドキュメントの入口。キット運用の正本は [`.agents/docs/`](../.agents/docs/)（PM routing · memory · lifecycle 詳細）。

**いま読むなら**: [`STATUS.md`](STATUS.md)（合意・実装・運用の一枚絵）

## 地図

| Path | Purpose |
|------|---------|
| [STATUS.md](STATUS.md) | Capability × 実装到達 × 次アクション |
| [project-state.yaml](project-state.yaml) | Phase / gate / scope（制御面） |
| [design/product/charter.md](design/product/charter.md) | H0 プロダクト合意（`agreed`） |
| [requirements/](requirements/) | P1 要求 · P2 要件 |
| [design/](design/) | H0–H5 設計 |
| [operations/](operations/) | 運用 · デプロイ · Phase 0 デバッグ到達 |
| [reviews/](reviews/) | P6 Check 記録 |
| [glossary/](glossary/) | 用語 |
| [adr/](adr/) | アーキテクチャ決定（0001–0005 accepted） |
| [INDEX.yaml](INDEX.yaml) | ターン用タグ索引（≤1 L3） |
| [PROJECT_LIFECYCLE.md](PROJECT_LIFECYCLE.md) | P0–P6 / H0–H5（キット由来コピー） |
| [LINEAR_PHASE_MAP.md](LINEAR_PHASE_MAP.md) | Linear ↔ P/H（任意） |
| [FIRST_PROJECT_START.md](FIRST_PROJECT_START.md) | キット起動手順（履歴・参照用） |

実装計画（PDCA）: [`.agents/plans/`](../.agents/plans/README.md)  
Git: [`.agents/docs/GIT_WORKFLOW.md`](../.agents/docs/GIT_WORKFLOW.md)

## 現状（要約）

- **合意**: Charter · MVP 要求 · inquiry-intake 要求/要件/設計 · Phase 0 運用方針
- **コード**: Must/Should capability のローカル Do+Check が一通り記録済み（詳細は STATUS）
- **次**: Phase 0 — AlterBooth Azure で見える + webhook 1 件（O-2/O-3 の人間確認待ち）

## ルール

- ファイル名・スラッグ: English kebab-case · 本文: 日本語（[LANGUAGE_POLICY](../.agents/docs/LANGUAGE_POLICY.md)）
- frontmatter: `status: draft | agreed | superseded`（`agreed` はユーザー明示確認後のみ）
- 実装計画は `docs/` に置かない（`.agents/plans/`）
- 新規ドキュメントを追加したら本 README と必要なら `INDEX.yaml` / `STATUS.md` を更新
