---
title: Check — Phase 0b host wiring publish
kind: review
status: pass
created: 2026-12-10
plan: .agents/plans/algorithms/phase0b-host-wiring-publish.md
---

# Check — Phase 0b host wiring publish

## Verdict

**pass** — Azure 上で health と基本 UI（catalog）が応答。Postgres なし（memory）。

## Evidence

| AC | Result | Note |
|----|--------|------|
| AC1 packages | pass | `scripts/package-function-app.mjs` → CJS zip（ESM indexing 失敗回避） |
| AC2 API health | pass | `GET https://func-alterock-api-dev.azurewebsites.net/api/health` → 200 |
| AC2 worker | pass | `func-alterock-worker2-dev`（westus2）に timers/queues 登録 |
| AC3 SWA HTML | pass | `https://brave-pond-074176f00.3.azurestaticapps.net/` → 200 |
| AC4 SWA→API | pass | SWA Standard + linked backend · `/api/health` · `/api/catalog` 200 |
| AC5 memory | pass | `DATABASE_URL` 未設定 · `TENANT_ID=alterbooth` · storage 設定あり |

## Notes / follow-ups

- Linux Y1 Dynamic は **1 Function App / plan**。eastus で API と worker を共有すると ServerFarm 破損
- Orphan: `func-alterock-worker-dev` · `func-alterock-wk-dev`（delete 失敗中）
- SWA は Free→Standard（BYO Functions link 要件）
- 次: Postgres 任意 · O-2 Backlog keys · orphan 掃除
