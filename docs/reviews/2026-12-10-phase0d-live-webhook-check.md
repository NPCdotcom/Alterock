---
title: Check — Phase 0d live Backlog webhook
kind: review
status: pass
created: 2026-12-10
related: docs/operations/debug-deploy/phase0-roadmap.md
---

# Check — Phase 0d live Backlog webhook

## Verdict

**pass（条件付き）** — Backlog 実 webhook が Alterock API で **HTTP 202** 受理。ops 一覧への inquiry 反映は memory 分離のため未（Postgres 待ち）。

## Evidence

| Check | Result |
|-------|--------|
| Native payload normalize | pass（UT + live） |
| Auth (HMAC / header / query) | pass |
| Backlog Webhook 登録（課題の追加） | pass |
| Live issue `SIKUTTAR-1` | pass |
| Backlog 送信履歴 status | **202** |
| ops `/api/operations/inquiries` | empty（API/worker 別 memory） |

## Follow-ups

1. Postgres（または単一プロセス）で accept→worker→ops を共有状態に
2. Webhook secret を query から HMAC/Key Vault へ
