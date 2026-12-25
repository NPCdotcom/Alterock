---
title: Alterock share layer
status: draft
updated: 2026-12-17
---

# 共有レイヤ（Wiki）

**正本は `docs/`。** GitHub Wiki はチーム間・外部向けの共有面で、正本から切り離して追従する。

このフォルダは Wiki 原稿の作業コピー。製品判断・ゲート・実装詳細の正本にはしない。  
食い違うときは Charter / STATUS / 要求 / 定例編纂を正とし、そのあと Wiki を直す。

公開リポジトリなので、招待 URL・秘密・個人 Azure の識別子は載せない。

## 追従ルール

1. 事実が変わったら、先に `docs/` の正本を直す
2. 共有に必要な差分だけ、この原稿と Wiki へ写す
3. Wiki 側だけで仕様を決めない
4. Wiki は説明用。Check 記録やゲート判定は `docs/reviews/` と `docs/project-state.yaml`

## Wiki ページ

| ページ | 役割 |
|--------|------|
| Home | 共有の入口 |
| [プロダクト像](プロダクト像.md) | 誰のためか · 目的 · 非目的 |
| [業務の流れ](業務の流れ.md) | As-Is / To-Be · 人と AI の境界 |
| [いまの到達](いまの到達.md) | 実装済み · 注意 · 12/24 |
| [画面の使い方](画面の使い方.md) | SWA 入場 · レビュー器 · Debug |
| [用語](用語.md) | 共有で使う短い語彙 |
| [共有のしかた](共有のしかた.md) | 誰が何を見るか · Wiki と docs の関係 |
| [正本の場所](正本の場所.md) | docs への案内 |

Wiki: https://github.com/NPCdotcom/Alterock/wiki
