---
title: Check — Phase 0d ops inquiry + 0e routing observation
kind: review
status: recorded
verdict: pass
plan: docs/operations/debug-deploy/phase0-roadmap.md
reviewed_at: "2026-12-10"
role: reviewer
---

# Check — Phase 0d ops inquiry + 0e routing observation

## Verdict

**pass**（0d 完了 · 0e 観測 OK。実コネクタと orphan cleanup は残）

## Evidence

| Check | Result |
|-------|--------|
| Webhook accept | `202` · `productIds=["sikuttar"]` · `githubTarget=NPCdotcom/Sikuttar` |
| Worker fetch | `fetch-canonical-issue` succeeded |
| Ops list | SWA `/api/operations/inquiries?focus=all&productId=sikuttar` → `SIKUTTAR-3` |
| Tenant | `TENANT_ID=debug`（catalog product home） |

## Fixes landed this turn

- Queue message parse: string / Buffer / Uint8Array / base64 / Buffer-JSON
- Stranded `transport_state=delivered` + `attempts=0` reclaim after 60s
- Package script: `npm install` into `.deploy/*` + Linux-friendly zip
- Deploy recovery: `syncfunctiontriggers` after zip when function list empty

## Remaining

- Mock Backlog/GitHub connectors（title `[mock] …`）
- Orphan eastus workers
- Webhook query secret → KV/HMAC
