---
title: Azure Phase 0 — personal free/credit subscription
kind: operations
status: agreed
agreed_at: "2026-12-10"
owner: project-team
updated: 2026-12-28
sources:
  - ./phase0-roadmap.md
  - ./account-boundaries.md
  - ../../adr/0005-phase0-debug-account-boundary.md
---

# Azure Phase 0 — personal free/credit subscription

## Decision (2026-12-10)

Phase 0 の最初のデプロイ先は **個人ディレクトリの無料/クレジット サブ**とする（案 A）。  
AlterBooth 配下サブが用意できたら **同 Bicep を差し替えて移設**する（サブ ID · テナントだけ差し替え）。

## Identifiers（わかりやすい名前）

| 項目 | 値 |
|------|-----|
| 表示名（Subscription name） | **`alterock-dev-personal`** |
| Subscription ID | `0b450a21-6112-4fde-a986-848296e92c0e` |
| Directory / Tenant | 既定のディレクトリ · `npcdotcomgmail.onmicrosoft.com` |
| ロール | 所有者 |
| プラン | Azure プラン（無料クレジット / 従量課金未アップグレード） |
| リージョン既定 | **Japan East** (`japaneast`) |
| Resource Group | **`rg-alterock-dev`** |
| 環境スロット | `dev`（`prod` は作らない） |

## 推奨タグ（サブ · RG · 主要リソース）

| Key | Value |
|-----|-------|
| `project` | `alterock` |
| `env` | `dev` |
| `boundary` | `personal-free` |
| `phase` | `phase0` |
| `purpose` | `debug-deploy` |

## コスト注意

- ホーム表示クレジットとバナー（例: 無料クレジット期限）を併用監視する
- PostgreSQL Flexible が主コスト。**B1ms 最小** · 使わないときは停止/削除
- SWA / Functions は無料枠優先
- 秘密はリポジトリに載せない（Key Vault / ローカル `.env`）

## Naming map（リソース）

| 種類 | 名前パターン（dev） |
|------|---------------------|
| Resource Group | `rg-alterock-dev` |
| Key Vault | `kv-alterock-dev`（グローバル一意のため suffix 可） |
| Storage (queue) | `stalterockdev`（小文字英数のみ） |
| Function App (api) | `func-alterock-api-jw-dev`（`func-alterock-api-dev` は切り戻し用の旧 API） |
| Function App (worker) | `func-alterock-worker2-dev`（`func-alterock-worker-dev` は orphan） |
| Static Web App | `swa-alterock-web-dev` |
| PostgreSQL Flexible | `psql-alterock-dev` |

## Deployed inventory（2026-12-10 · 0b）

| リソース | 実名 | Location | 状態 |
|----------|------|----------|------|
| Resource Group | `rg-alterock-dev` | japaneast | Succeeded |
| Key Vault | `kv-alterock-dev-5oklrb` | japaneast | Succeeded |
| Storage | `stalterockdev5oklrb` | japaneast | Succeeded |
| Queues | `alterock-classify` · `alterock-fetch-canonical-issue` · `alterock-ensure-github-link` | (storage) | Succeeded |
| Static Web App | `swa-alterock-web-dev` | eastasia | Standard · linked → API |
| SWA URL | `https://brave-pond-074176f00.3.azurestaticapps.net` | | UI + `/api/*` proxy |
| Function API | `func-alterock-api-jw-dev` | japanwest · Node 22 · Y1 | Running · SWA linked（2026-12-25〜） |
| 旧 Function API | `func-alterock-api-dev`（plan `EastUSLinuxDynamicPlan`） | eastus · Node 22 · Y1 | Running · 未接続（切り戻し用） |
| Function Plan (Worker) | `WestUS2LinuxDynamicPlan` | westus2 | Y1 |
| Function Worker | `func-alterock-worker2-dev` | westus2 · Node 22 | Running · timers/queues indexed |
| Orphans（要掃除） | `func-alterock-worker-dev` · `func-alterock-wk-dev` | eastus | plan 共有破損 · delete 失敗中 |
| PostgreSQL | `psql-alterock-dev` | japaneast · B1ms · db `alterock` | Ready · `DATABASE_URL` on api/worker2 |

### Deploy note

- Japan East **Y1 quota = 0** → API は japanwest（上限 1）、worker は westus2
- API の接続先を変えるとき（2026-12-25 の実績）:
  - `az staticwebapp functions unlink` はこの接続に使えない（CLI 2.94.1 で IndexError）。ARM の `staticSites/linkedBackends` を DELETE → PUT する
  - つなぐと API の未ログイン時の動作が `RedirectToLoginPage` に変わり、`/api/*` が 500 になった。直後に `Return401` へ戻し、API を再起動する
  - 外せたことを確認してから次へ進む。だめなら同じ手順で旧 API に戻す
- 反映は `pnpm package:functions` のあと `pnpm deploy:api`、終わってから `pnpm deploy:worker`。同時には動かさない（2026-12-28、入れ替えが2回重なって DB の接続が足りなくなり、約1分 500 が出た）
  - アプリが使える接続は 35（`max_connections` 50 から予約 15 を引く）。普段の最大は API 3×4 台とワーカー 4×2 台で 20。入れ替え中は新旧の両方が接続を持つ
  - スクリプトは接続に空きができるまで待ち、関数が登録されないときだけ、空きを確かめて1回同期する。`node scripts/deploy-function-app.mjs api --check` は読むだけ
- Linux Y1 Dynamic は **plan あたり 1 Function App**。API と worker を同一 plan に載せると ServerFarm 解決が壊れる
- SWA Free は BYO Functions link 不可 → **Standard** に上げて API を link
- Functions パッケージは esbuild **CJS**（ESM だと indexing 0 件になりうる）· `WEBSITE_RUN_FROM_PACKAGE`
- Postgres は 2026-12-10 に CLI で追加（Bicep 再適用は Function リージョン差分があるため未実施）· KV: `DATABASE-URL`

## Facts / Assumptions / Open

### Facts

- 2026-12-10: ユーザーが案 A を選択。サブ名 `alterock-dev-personal` · タグ適用 · Bicep bootstrap 成功
- 2026-12-10: 0b Check — SWA `/` · `/api/health` · `/api/catalog` 200
- AlterBooth ディレクトリ側のサブは 0 件だった

### Assumptions

- 個人無料/クレジットで Phase 0 完了後、AlterBooth へ移設できる

### Backlog（O-2 · 2026-12-10）

| 項目 | 値 |
|------|-----|
| Space URL | `https://npcdotcom.backlog.com` |
| spaceKey | `npcdotcom` |
| projectKey | `SIKUTTAR` |
| プロジェクト名 | Alterock Sikuttar Debug |
| API settings | `BACKLOG_SPACE_KEY` · `BACKLOG_PROJECT_KEY` · `BACKLOG_WEBHOOK_SECRET`（secret は `.deploy/backlog-webhook-secret.txt` · gitignore） |

### Webhook（O-4 · 2026-12-10）

| 項目 | 値 |
|------|-----|
| Hook 名 | Alterock Phase0 intake |
| URL | SWA `/api/webhooks/backlog` + `?secret=`（UI に secret 欄なしのため Phase 0 暫定） |
| イベント | 課題の追加 |
| 検証 | `SIKUTTAR-1` → 送信履歴 status **202** |
| 実装 | native payload 正規化 · HMAC / header / query 認証 |

### Postgres（2026-12-10）

| 項目 | 値 |
|------|-----|
| Server | `psql-alterock-dev.postgres.database.azure.com` |
| SKU | Standard_B1ms · PG 16 · 32GB |
| DB | `alterock` |
| Apps | `DATABASE_URL` → api + `func-alterock-worker2-dev` |
| KV | `DATABASE-URL` · `POSTGRES-ADMIN-PASSWORD` |
| 確認 | intake migrate + `intake_events`/`intake_jobs` 永続 · webhook 202 |

### Intake / routing（2026-12-10）

| 項目 | 値 |
|------|-----|
| `TENANT_ID` | `debug`（Sikuttar product home） |
| `GITHUB_DEFAULT_REPOSITORY` | `NPCdotcom/Sikuttar` |
| 観測 | webhook 202 · `productIds=["sikuttar"]` · ops `productId=sikuttar` で 1 件 |
| Worker | `func-alterock-worker2-dev` · zip 後は `syncfunctiontriggers` |
| Connector | 2026-12-10 当時 mock。G3（2026-12-12）以降は live |

### SWA auth / roles（G2 · 2026-12-12 · 招待ロック 2026-12-17）

| 項目 | 値 |
|------|-----|
| 方針 | GitHub ログイン + 招待ロール `agent` / `approver`（兼任可）。**招待なしでは閲覧不可** |
| エッジ | `staticwebapp.config.json` — webhook/health/`/.auth/*` 以外は `agent` または `approver` |
| 許可メンバー | Charter 共同者: `NPCdotcom` · `Takasaki-06` · `waho75` · `fuwa-shacho`（メンター言及の 5 枠のうち 4） |
| 招待 | 上の4名は受諾済み（2026-12-28 にユーザー一覧で確認）。リンクは `.deploy/swa-invites.json`（未 commit） |
| API | `ALTEROCK_AUTHZ_MODE=swa` · 採用と reflect は approver のみ · BYO 向け `ALTEROCK_SWA_ROLE_OVERRIDES` |
| API の前提 | App Service 認証（Easy Auth）が有効であること。`WEBSITE_AUTH_ENABLED=True` か `ALTEROCK_PLATFORM_AUTH=enforced` が無いと、権限が必要な API は 401。後者は Easy Auth の有効を確認してから設定する |
| 通常 UI | レビュー器（`ReviewWorkspace`）。従来パネルは Debug。2026-12-17 に SWA + API 反映 |
| Check | [`../../reviews/2026-12-12-mvp-g2-swa-auth-check.md`](../../reviews/2026-12-12-mvp-g2-swa-auth-check.md) · 運用メモ [`../../reviews/2026-12-17-swa-invite-lock-check.md`](../../reviews/2026-12-17-swa-invite-lock-check.md) · [`../../reviews/2026-12-17-review-workspace-vessel-check.md`](../../reviews/2026-12-17-review-workspace-vessel-check.md) |

### Live connectors / secrets（G3 · 2026-12-12）

| 項目 | 値 |
|------|-----|
| Backlog | API キーメモ `alterock-dev-g3` · KV `BACKLOG-API-KEY` · `BACKLOG_CONNECTOR_MODE=live` |
| Backlog proof | 実課題 SIKUTTAR-2 · inquiry `c996c010-…` · title 非 mock |
| GitHub | `GITHUB_CONNECTOR_MODE=live` · KV `GITHUB-TOKEN` · Issue [#36](https://github.com/NPCdotcom/Sikuttar/issues/36) |
| Webhook | 名 `Alterock intake (dev)` · KV `BACKLOG-WEBHOOK-SECRET` · UI に HMAC 欄なし → query 継続 |
| KV inventory | `BACKLOG-API-KEY` · `BACKLOG-WEBHOOK-SECRET` · `GITHUB-TOKEN` · `DATABASE-URL` · `POSTGRES-ADMIN-PASSWORD` · `AZURE-OPENAI-*` |
| Check | [`../../reviews/2026-12-12-mvp-g3-live-connectors-check.md`](../../reviews/2026-12-12-mvp-g3-live-connectors-check.md) |

### Azure OpenAI（Wave 1 事前 · 2026-12-12）

| 項目 | 値 |
|------|-----|
| Provider | `Microsoft.CognitiveServices` Registered |
| Account | `oai-alterock-dev` · japaneast · S0 |
| Endpoint | `https://oai-alterock-dev.openai.azure.com/` |
| Deployment name | `gpt-4o-mini`（model **gpt-4.1-mini** 2025-04-14 · GlobalStandard · 旧 gpt-4o-mini 版は deprecating） |
| Deployment name（ベクトルの試験用） | `text-embedding-3-small`（版 1 · GlobalStandard · 1分に5万トークンまで）。アプリからは使っていない |
| KV | `AZURE-OPENAI-API-KEY` · `AZURE-OPENAI-ENDPOINT` · `AZURE-OPENAI-DEPLOYMENT` |
| App settings（デプロイ後） | `ANSWER_DRAFT_COMPOSER=azure_openai` · endpoint/key/deployment を KV ref または app settings 注入 |

### Repo metadata（2026-12-12）

| Repo | 設定 |
|------|------|
| `NPCdotcom/Alterock` | description · homepage=SWA · topics `alterock,backlog,azure,typescript` |
| `NPCdotcom/Sikuttar` | description = debug transfer / G3 sandbox |

### Open

- Orphan worker（eastus）削除
- Queue stranded reclaim 自動化
- Japan East の Y1 quota 申請（任意）
- 無料試用の終了日の確認（遅くとも 2027-01-09 ごろの見込み）
- API の Backlog 返信は mock 固定（投稿されない）。live の接続は未実装
- GitHub token を durable PAT/App へ
- L5 Identity picker は Alterbooth Azure Go 後
