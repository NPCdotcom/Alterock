---
title: Check — MVP G2 SWA auth / roles
kind: review
status: recorded
verdict: pass
plan: docs/requirements/product-mvp/到達チェックリスト.md
reviewed_at: "2026-12-12"
role: reviewer
---

# Check — MVP G2 SWA auth / roles

## Verdict

**pass**（SWA エッジで未ログイン遮断 · API で `agent` / `approver` 境界 · C1/C2 actor 維持）

## Gate table

| # | Result | Evidence |
|---|--------|----------|
| G2.1 | pass | SWA `/` · `/api/operations/inquiries` → **302** `/.auth/login/github` · `/api/health` **200** · webhook 匿名到達（不正 body で **400**、認証リダイレクトではない） |
| G2.2 | pass | `authorizeSwaRequest` UT · UI が roles 表示 · 招待ロール `agent` / `approver`（兼任可） |
| G2.3 | pass | `reflect` は `requireAuthz(..., "approver")` · agent-only は 403（UT）· UI でも approver 以外は反映ボタン無効 |
| G2.4 | pass | 空欄 actor → C2 `service:alterock-operator` · 明示 / SWA principal → C1 `user:…`（`actorHintFromPrincipal` · panels） |

## Code / config

- `apps/web/public/staticwebapp.config.json` — webhook/health 以外の `/api/*` と `/*` は `authenticated`
- `apps/api/src/swa-principal.ts` · `require-authz.ts` — Azure 上は `ALTEROCK_AUTHZ_MODE=swa`（未設定時も `WEBSITE_SITE_NAME` があれば swa）
- ローカルは authz `open`（`WEBSITE_SITE_NAME` なし）
- Web: `AuthProvider` · TopBar ログイン/ロール · Reflection は approver ゲート

## Live notes

- SWA デプロイ済: `https://brave-pond-074176f00.3.azurestaticapps.net`
- API zip デプロイ済 · app setting `ALTEROCK_AUTHZ_MODE=swa`
- Function App Easy Auth（SWA identity）有効のため **Functions 直 URL は 401**（公開面は SWA）。ロール境界の実行時証明は SWA→API 経由 + UT。
- 運用者は SWA 招待で `agent` / `approver` を付与する（例: `az staticwebapp users invite … --roles agent,approver`）

## Tests

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/api test` | 36 pass（含 swa-principal） |
| `pnpm --filter @alterock/web test` | 20 pass（含 swaAuth） |

## Remaining

- GitHub 利用者への実招待（ロール付与）は gate_keeper が実施
- 任意 G3 実コネクタ
