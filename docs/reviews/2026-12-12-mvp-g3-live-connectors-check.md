---
title: Check — MVP G3 live connectors
kind: review
status: recorded
verdict: pass
plan: docs/requirements/product-mvp/到達チェックリスト.md
reviewed_at: "2026-12-12"
role: reviewer
---

# Check — MVP G3 live connectors

## Verdict

**pass**

## Gate table

| # | Result | Evidence |
|---|--------|----------|
| G3.1 | pass | Backlog API キー発行（メモ `alterock-dev-g3`）· KV `BACKLOG-API-KEY` · worker `BACKLOG_CONNECTOR_MODE=live` · 実課題 **SIKUTTAR-2** を live fetch → inquiry `c996c010-…` title **`[Alterock G3] live backlog fetch …`**（`[mock]` なし） |
| G3.2 | pass | live GitHub writer · Sikuttar Issue 作成履歴あり · 本 run の ensure-github-link **succeeded** · link は DB `external_links` |
| G3.3 | pass | KV: `BACKLOG-API-KEY` · `BACKLOG-WEBHOOK-SECRET` · `GITHUB-TOKEN` · `DATABASE-URL` · Functions MI + Secrets User。Webhook 名を `Alterock intake (dev)` に整理。当該 Backlog UI に HMAC secret 欄なし → query secret は当面許可（flag） |

## Config performed this turn

### Backlog
- 個人 API キー発行
- Webhook 表示名更新
- 実課題 SIKUTTAR-2 作成 + SWA webhook 202

### Azure
- KV secrets 追加/参照
- worker: `BACKLOG_API_KEY` · `BACKLOG_CONNECTOR_MODE=live` · `GITHUB_CONNECTOR_MODE=live`
- RG tags 再適用

### GitHub（CLI · ブラウザは未ログイン）
- `NPCdotcom/Alterock` description · homepage（SWA）· topics
- `NPCdotcom/Sikuttar` description（debug transfer target）

## Notes

- fetch/github キューで `transport_state=delivered` + queue 空の stranded が再発 → 手動 requeue で回復。outbox reclaim 強化は follow-up。
- GitHub token は `gh auth` 由来（debug）。本運用前に durable PAT / App 推奨。
- SWA 招待ロールは Alterbooth Azure Go 待ちで未実施。
- 追記 2026-12-17: 招待ロックを実施。詳細は [note](2026-12-17-swa-invite-lock-check.md)。
