---
title: Linking / integration roadmap
kind: design
phase: P4
scope_level: H4
status: agreed
agreed_at: "2026-12-10"
updated: "2026-12-15"
---

# Linking / integration roadmap

> **Agreed 2026-12-10**: expand explicit links (Identity · Tenant · Product · Backlog · GitHub · Actor), not a crypto ledger.  
> Order: **document → product registry + actor defaults → GitHub org discovery**.

## 1. Goal

Make every side effect answer: **who / which tenant / which product / which Backlog project / which GitHub repo**, with durable snapshots and audit actors.

## 2. Link objects (recognition)

| Link | Meaning | Phase |
|------|---------|-------|
| Tenant ↔ Identity | SWA login / invited roles | later auth polish |
| Tenant ↔ Operator account (C2) | Dedicated service actor for ops automation | **now** |
| Explicit human actor (C1) | Override when a person must be named | **now** |
| Tenant ↔ Product | Registered product homes | **now** |
| Product ↔ GitHub repository | Transfer / knowledge home target | **now** (manual); discovery next |
| Tenant ↔ Backlog space/project | Allowlist intake | Phase 0d done; catalog-backed later |
| Tenant ↔ GitHub Org/App | Search repos for product binding | after L4 |

## 3. Actor policy (agreed)

| Mode | When | Actor value shape |
|------|------|-------------------|
| **C2 default** | No explicit actor | `service:alterock-operator` (tenant-scoped later: `service:operator:{tenantId}`) |
| **C1 override** | Operator fills/selects a person | `user:…` / SWA principal id |

Workers and system relays keep their own actors (`system:worker`, etc.). UI/ops commands use C2 unless C1 is specified.

## 4. Delivery slices

| Slice | Outcome | Status |
|-------|---------|--------|
| **L0 Roadmap** | This document + INDEX | **done** |
| **L1 RegisterProduct** | API + ops UI to add product under a tenant (optional githubRepository) | **done**（Postgres catalog · Wave 1） |
| **L2 Actor defaults** | Ops panels default to C2; optional C1 field | **done** |
| **L3 GitHub discovery** | Tenant-linked Org/App; search repos → bind to product | **done**（Wave 2 Go 2026-12-15 · = **B-C**） |
| **L4 Catalog persistence** | Postgres-backed catalog + credential refs（KV 名）= **B-A** | **done**（Wave 1） |
| **L5 Identity binding** | SWA principal as first-class C1 picker | Alterbooth Azure Go 後 |
| **L6 AI draft adapter** | Azure OpenAI composer（mock フォールバック）= **A-A** | **done**（Wave 1） |
| **L7 AI classify** | LLM LabelAssigner（= **A-B**） | **done**（Wave 2 Go 2026-12-15） |
| **L8 Config snapshot** | JSONB import/export（= **B-B**） | **done**（Wave 2 Go） |

## 5. Non-goals (near term)

- Literal blockchain / public ledger
- Multi-company SaaS onboarding UI
- Automatic repo creation without human confirm

## 6. Next actions

1. ~~RegisterProduct / C2 actor~~ done。
2. ~~審議合意~~: [durable-binding-and-ai-adapters](./durable-binding-and-ai-adapters.md)（B-A + A-A · 残は後続保持）。
3. ~~Wave 1~~: L4 / L6 / B4–B5 landed（`fbf78e3`）。
4. ~~Wave 2~~: L7/A-B · L3/B-C · L8/B-B · A-C landed（`e8d2f55` · smoke 2026-12-15）。
5. **L5 Identity binding** — Alterbooth Azure Go 後。
6. 企業接続 · SWA 招待 · orphaned Functions 整理。
