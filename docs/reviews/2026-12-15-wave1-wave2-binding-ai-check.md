---
title: Wave 1 / Wave 2 binding + AI — landed note
kind: review
status: pass
phase: P6
scope: durable-binding-and-ai-adapters
created: 2026-12-15
updated: 2026-12-15
sources:
  - ../design/programs/durable-binding-and-ai-adapters.md
  - ../design/programs/linking-integration-roadmap.md
---

# Wave 1 / Wave 2 — binding + AI landed

> 正式な長文 Check の代替ではない。**コミット + smoke** を docs 地図から辿れるようにする到達メモ。

## Verdict

**pass（landed）** — Wave 1（B-A + A-A）と Wave 2（A-B · B-C · B-B · A-C）が main に入り、2026-12-15 smoke で主要経路を確認。

## Commits

| Wave | SHA | Summary |
|------|-----|---------|
| 1 | `fbf78e3` | durable catalog · AOAI draft · MVP live path |
| 2 | `e8d2f55` | A-B classify · B-C GitHub discovery · B-B snapshot · A-C unified |
| docs | `b0af5a4` | linking L3/L7/L8 → done |
| wire | `d018553` | `INQUIRY_PIPELINE=unified` into draft generate |

## Smoke（2026-12-15）

| Check | Result |
|-------|--------|
| `LABEL_ASSIGNER=azure_openai` | labels `area.auth` / `api` + `topic.defect` |
| `GET /api/catalog/github/repos?org=NPCdotcom` | Sikuttar を返す |
| `INQUIRY_PIPELINE=unified` | generate の `promptVersion` に `pipeline:unified` |

## Maps to

| ID | Linking | Status |
|----|---------|--------|
| B-A | L4 | done |
| A-A | L6 | done |
| A-B | L7 | done |
| B-C | L3 | done |
| B-B | L8 | done |
| A-C | （統合パス） | done |
| L5 | Identity | **deferred**（Alterbooth Azure Go） |

## Open / residual

- SWA operator invites · L5 — Alterbooth Azure Go 待ち
- 追記 2026-12-17: SWA 招待ロックは実施済み（[note](2026-12-17-swa-invite-lock-check.md)）。L5 は Alterbooth Azure Go 後のまま
- Orphaned Functions cleanup（eastus Y1 share）
- Webhook query secret 依存（Backlog UI に HMAC 欄なし）
