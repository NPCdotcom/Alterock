---
title: Review workspace vessel — local landed note
kind: review
status: recorded
verdict: pass
reviewed_at: "2026-12-17"
role: builder
---

# レビュー器 B — 2026-12-17

> 正式な長文 Check の代替ではない。案 B Go 後のローカル到達を、docs 地図から辿れるようにするメモ。

## Verdict

**pass** — 通常画面の顔をレビュー器にし、SWA と API へ反映した。

## Change

| Item | Before | After |
|------|--------|-------|
| 通常 UI | UUID 手入力パネルの縦積み | 一覧選択 → 質問本文 + 草案 → 編集 / 差戻し / 承認 |
| 質問本文 | GET inquiry に `body` なし | `InquiryLabelsView.body` を返す |
| 根拠 | 草案側の ID のみ | 器に検索ヒットのスロット |
| 従来パネル | 常時表示 | Debug 時のみ |
| 承認 / 反映 | 画面は薄い | 画面は `approver`。review API はまだ `agent` |

## Evidence

- `apps/api` 39 pass · `apps/web` 29 pass · typecheck pass
- ローカル: レビュー器表示 · Debug で従来パネル · JA/EN · 1280 二列 · 390 縦積み
- SWA `https://brave-pond-074176f00.3.azurestaticapps.net/` · NPCdotcom ログイン
- 通常面: 一覧 → SIKUTTAR-2 質問本文表示（GET inquiry `body`）
- Debug: SIKUTTAR-5 の既存草案を同一画面で表示。承認は `in_review` まで無効
- 未ログイン `/` は GitHub ログインへ 302。health GET 200

## Remaining

- 招待 3 名の受諾（期限 2026-12-24）→ 2026-12-28 に受諾済みと確認
- review API ロールを `approver` に揃えるかは未決 → その後、採用は `approver` のみに変更
- モックを器に載せるか、別ファイルの絵のまま 12/24 に出すか
- ライブの提出→承認→反映は、このメモでは未実施（既存草案の表示まで）
