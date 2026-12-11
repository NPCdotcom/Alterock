# Infra (Bicep) — Alterock Phase 0

## Active target (2026-12-10 · 案 A)

| Item | Value |
|------|-------|
| Subscription name | `alterock-dev-personal` |
| Subscription ID | `0b450a21-6112-4fde-a986-848296e92c0e` |
| Directory | `npcdotcomgmail.onmicrosoft.com` (personal) |
| Boundary tag | `personal-free` |
| Region (core) | Japan East (`japaneast`) |
| SWA region | East Asia (`eastasia`) — Free SKU |
| Functions region | East Asia (`eastasia`) — Japan East Y1 quota was 0 |
| Resource Group | `rg-alterock-dev` |
| Last deploy | bootstrap-2 + CLI Postgres (2026-12-10) · `psql-alterock-dev` Ready |
| SWA URL | `https://brave-pond-074176f00.3.azurestaticapps.net` |
| Detail doc | [`docs/operations/debug-deploy/azure-dev-personal.md`](../docs/operations/debug-deploy/azure-dev-personal.md) |

AlterBooth サブが用意できたら `accountBoundary=alterbooth` と subscription を差し替える。

## Layout

| Path | Role |
|------|------|
| `main.bicep` | Subscription scope → RG + platform module |
| `modules/platform-dev.bicep` | Storage/Queue · Key Vault · Functions · SWA · optional Postgres |
| `parameters/dev.bicepparam` | Phase 0 `dev` parameters |

## Deploy (Cloud Shell / az)

ローカルに `az` が無い場合はポータルの Cloud Shell を使う。

```bash
# 正しいサブを選択
az account set --subscription 0b450a21-6112-4fde-a986-848296e92c0e
az account show -o table

# 検証
az deployment sub create \
  --location japaneast \
  --template-file infra/main.bicep \
  --parameters infra/parameters/dev.bicepparam \
  --what-if

# 適用（Postgres なし · 推奨の初回）
az deployment sub create \
  --name alterock-dev-bootstrap \
  --location japaneast \
  --template-file infra/main.bicep \
  --parameters infra/parameters/dev.bicepparam

# Postgres を足すときだけ（クレジット消費に注意）
# NOTE: 2026-12-10 は Function リージョン差分回避のため az CLI で psql-alterock-dev を作成済み。
# フル Bicep 再適用は functionAppsLocation を現行（eastus/westus2）に揃えてから。
az deployment sub create \
  --name alterock-dev-with-pg \
  --location japaneast \
  --template-file infra/main.bicep \
  --parameters infra/parameters/dev.bicepparam \
  --parameters includePostgres=true postgresAdminPassword='<from-keyvault-or-prompt>'
```

## Cost guardrails

- 既定で `includePostgres=false`
- Functions = Consumption (Y1) · SWA = Free · Storage = Standard_LRS
- 使わないときは Postgres 停止/削除 · RG ごと掃除可

## Secrets

Do not commit connection strings, webhook secrets, or Postgres passwords.
