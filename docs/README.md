---
title: Alterock project documentation
updated: 2026-12-17
---

# Alterock — プロジェクトドキュメント

製品ドキュメントの入口。キット運用の正本は [`.agents/docs/`](../.agents/docs/)（PM routing · memory · lifecycle 詳細）。

**いま読むなら**: [`STATUS.md`](STATUS.md)  
**チーム共有面**: [GitHub Wiki](https://github.com/NPCdotcom/Alterock/wiki)（正本は本 `docs/`。Wiki は切り離して追従。原稿は [`share/`](share/)）

## 地図

| Path | Purpose |
|------|---------|
| [STATUS.md](STATUS.md) | Capability × レイヤ到達 × 次アクション |
| [share/](share/) | Wiki 共有面の原稿（正本ではない · 追従用） |
| [project-state.yaml](project-state.yaml) | Phase / gate / scope（制御面） |
| [design/product/charter.md](design/product/charter.md) | H0 プロダクト合意（`agreed`） |
| [requirements/](requirements/) | P1 要求 · P2 要件 · MVP 到達チェックリスト |
| [design/](design/) | H0–H5 設計（capability 深掘りは後回し可） |
| [design/programs/standup-2026-12-17-deliberation.md](design/programs/standup-2026-12-17-deliberation.md) | 定例の実装照合 · 解釈 · 図草稿 · レビュー器 B |
| [operations/](operations/) | 運用 · Phase 0 デバッグ到達 |
| [reviews/](reviews/) | P6 Check / 到達メモ |
| [glossary/](glossary/) | 用語 |
| [adr/](adr/) | アーキテクチャ決定（0001–0005） |
| [INDEX.yaml](INDEX.yaml) | ターン用タグ索引（≤1 L3） |
| [PROJECT_LIFECYCLE.md](PROJECT_LIFECYCLE.md) | P0–P6 / H0–H5（キット由来コピー） |
| [LINEAR_PHASE_MAP.md](LINEAR_PHASE_MAP.md) | Linear ↔ P/H（任意） |
| [FIRST_PROJECT_START.md](FIRST_PROJECT_START.md) | キット起動手順（履歴・参照用） |

実装計画（PDCA）: [`.agents/plans/`](../.agents/plans/README.md)  
Git: [`.agents/docs/GIT_WORKFLOW.md`](../.agents/docs/GIT_WORKFLOW.md)

## 現状（要約 · 2026-12-17）

- **到達**: L-Algo · L-Debug · L-Product（G1+G2）· G3 · **Wave 1/2**（catalog Postgres · AOAI draft/classify · GitHub discovery · unified pipeline）
- **SWA**: GitHub ログインだけでは入れない。招待ロール `agent`/`approver` の開発メンバー限定
- **画面**: 通常はレビュー器（一覧 → 質問+草案 → 承認）。従来パネルは Debug。SWA に反映済み
- **企業接続前**: Alterbooth Azure Go / L5 Identity は保留
- **正本プログラム**: [`design/programs/durable-binding-and-ai-adapters.md`](design/programs/durable-binding-and-ai-adapters.md)
- **定例 2026-12-17**: [`design/programs/standup-2026-12-17-deliberation.md`](design/programs/standup-2026-12-17-deliberation.md)（draft · 会議認識と実装のずれ · レビュー器 B 実装）
- **設計ギャップ**: capability 別 H1–H4 本文は後回し可（STATUS §6）

## ルール

- ファイル名・スラッグ: English kebab-case · 本文: 日本語（[LANGUAGE_POLICY](../.agents/docs/LANGUAGE_POLICY.md)）
- frontmatter: `status: draft | agreed | superseded`（`agreed` はユーザー明示確認後のみ）
- 実装計画は `docs/` に置かない（`.agents/plans/`）
- 新規ドキュメントを追加したら本 README と必要なら `INDEX.yaml` / `STATUS.md` を更新
