---
title: Check — Phase 0 Postgres enable
kind: review
status: pass
created: 2026-12-10
---

# Check — Phase 0 Postgres enable

## Verdict

**pass（条件付き）** — Flexible Server + `DATABASE_URL` + migrate/永続化まで成功。ops inquiry 行は worker `fetch-canonical-issue` 完了待ち。

## Evidence

| Item | Result |
|------|--------|
| Provider register `Microsoft.DBforPostgreSQL` | pass |
| Server `psql-alterock-dev` B1ms PG16 | Ready |
| DB `alterock` + Azure firewall | pass |
| KV `DATABASE-URL` / `POSTGRES-ADMIN-PASSWORD` | pass |
| App settings api + worker2 | pass |
| Intake migrate + persist | pass（`intake_events` · `intake_jobs` n≥1） |
| ops inquiries rows | empty（job queued/delivered · inquiry 未作成） |

## Follow-ups

1. worker が fetch-canonical を成功させ inquiry を書く（mock/live Backlog reader）
2. Bicep `includePostgres` を現行 Function 配置と揃えて再同期
