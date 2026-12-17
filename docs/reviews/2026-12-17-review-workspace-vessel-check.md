---
title: Review workspace vessel — local landed note
kind: review
status: recorded
verdict: pass-local
reviewed_at: "2026-12-17"
role: builder
---

# レビュー器 B — 2026-12-17

> 正式な長文 Check の代替ではない。案 B Go 後のローカル到達を、docs 地図から辿れるようにするメモ。

## Verdict

**pass-local** — 通常画面の顔をレビュー器にした。ライブ SWA への反映はデプロイ後に追記する。

## Change

| Item | Before | After |
|------|--------|-------|
| 通常 UI | UUID 手入力パネルの縦積み | 一覧選択 → 質問本文 + 草案 → 編集 / 差戻し / 承認 |
| 質問本文 | GET inquiry に `body` なし | `InquiryLabelsView.body` を返す |
| 根拠 | 草案側の ID のみ | 器に検索ヒットのスロット |
| 従来パネル | 常時表示 | Debug 時のみ |
| 承認 / 反映 | 画面は薄い | 画面は `approver`。review API はまだ `agent` |

## Evidence（ローカル）

- `apps/api` · `apps/web` テスト · typecheck pass（実装ターン）
- ブラウザ: レビュー器表示 · Debug で従来パネル · JA/EN · 1280 二列 · 390 縦積み
- ライブの選択→編集→承認は、このメモ時点では SWA 未反映のため未実施

## Remaining

- SWA と API Functions のデプロイ（GET inquiry の `body` を含む）
- 招待 3 名の受諾
- review API ロールを `approver` に揃えるかは未決
- モックを器に載せるか、別ファイルの絵のまま 12/24 に出すか
