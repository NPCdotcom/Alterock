---
title: SWA invite lock — development members only
kind: review
status: recorded
verdict: pass
reviewed_at: "2026-12-17"
role: builder
---

# SWA invite lock — 2026-12-17

## Verdict

**pass**（エッジを `agent`/`approver` に変更しデプロイ。未ログインは GitHub ログインへ。招待リンクは開発メンバー 3 名分を発行）

## Why

メンター指摘: GitHub アカウントがあれば誰でも見られる。招待ロールで開発メンバーに限定する。  
参照: [Manage roles](https://learn.microsoft.com/azure/static-web-apps/authentication-custom#manage-roles)

## Change

| Item | Before | After |
|------|--------|-------|
| `/*` · `/api/*` | `authenticated` | `agent` · `approver` |
| webhook · health · `/.auth/*` | 到達可 | 維持（intake / 招待受諾） |
| 403 | なし | `/access-denied.html` |
| 許可 | GitHub ログイン全員 | Charter 共同者 4 名 |

## Members

| GitHub | Role | 状態 |
|--------|------|------|
| NPCdotcom | agent, approver | 既に Role Management に存在 |
| Takasaki-06 | agent, approver | 招待発行 · 受諾待ち |
| fuwa-shacho | agent, approver | 招待発行 · 受諾待ち |
| waho75 | agent, approver | 招待発行 · 受諾待ち（Charter 共同者 · 現 GitHub collaborator 一覧には未掲載） |

招待 URL は秘密相当。リポジトリには置かず `.deploy/swa-invites.json`。

## Evidence

- 未ログイン `/` · `/api/operations/inquiries` → 302 GitHub login
- `/api/health` GET 200 · webhook POST 空 body 400（匿名到達）
- `/access-denied.html` 200
- ログイン済み NPCdotcom ブラウザでワークスペース表示
- API `ALTEROCK_SWA_ROLE_OVERRIDES` に 4 名を追加（BYO Functions の custom role 欠落対策）

## Remaining

- 招待 3 名のリンク受諾（期限 2026-12-24）→ 2026-12-28 に4名とも登録済みと確認
- 5 人目が必要なら GitHub handle を指定して追加招待
- L5 Identity picker は Alterbooth Azure Go 後のまま
