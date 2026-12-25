# Alterock

Backlog 問い合わせ対応を支援する AI 活用 Web アプリ（社内エンジニア向け）。

- Charter: [`docs/design/product/charter.md`](docs/design/product/charter.md)（`agreed`）
- チーム共有（Wiki · 正本は docs/）: https://github.com/NPCdotcom/Alterock/wiki
- 正本ドキュメント: [`docs/README.md`](docs/README.md)
- Repository: https://github.com/NPCdotcom/Alterock

## Stack (MVP)

| Layer | Choice |
|-------|--------|
| Language | TypeScript only (apps) |
| Web | React + Vite → Azure Static Web Apps |
| API / Worker | Azure Functions v4 |
| DB | PostgreSQL + JSONB + pgvector |
| Async | Azure Queue Storage + Timer |
| Package manager | pnpm workspaces |

## Monorepo layout

```text
apps/web                      React UI (review / approve)
apps/api                      HTTP API (ingest, query, approve)
apps/worker                   Queue/Timer jobs (classify, reindex, …)
packages/domain               Domain types & pure transforms
packages/contracts            Zod/REST contracts
packages/connectors           Backlog / GitHub / sources / identity / AI adapters
packages/knowledge-maintenance Label/vector generation jobs
infra/                        Bicep parameters (later)
```

## Setup

```powershell
pnpm install
pnpm --filter @alterock/web dev
```

Requires Node.js 24+. Copy `.env.example` to `.env` for local values.

## Notes

- Enterprise connectors start in **mock** mode until credentials are confirmed.
- Vector search is installed via schema later; runtime flag defaults to off.
- Do not commit `.agents/memory/**`, `.env`, or `temp/`.
