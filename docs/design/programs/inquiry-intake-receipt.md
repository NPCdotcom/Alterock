---
title: inquiry-intake receipt program
status: agreed
agreed_at: "2026-12-09"
phase: P3
scope_level: program
scope: inquiry-intake
updated: 2026-12-09
requirements:
  - ../../requirements/inquiry-intake/要求.md
  - ../../requirements/inquiry-intake/要件.md
elements:
  - ../elements/inquiry-intake.md
systems:
  - ../systems/inquiry-intake-pipeline.md
---

# inquiry-intake receipt program

Backlog Webhook を企業内で冪等に受理し、durable inbox / outbox と後続 job を確定する H4 program。

## 1. Responsibility

所有:

- HTTP receipt 境界（検証、routing 解決、`202` / 拒否）
- SourceEvent の永続化と重複収束
- fetch-canonical-issue job の atomic 発行
- product registry / share policy / source routing の参照（登録・変更 UI は後続）

所有しない:

- Backlog 正本取得の完了処理本体（後続 worker program）
- GitHub Issue 作成本体
- ラベル分類・回答生成

## 2. Recognition used

- Product（registry）
- SharePolicy
- SourceRouting
- SourceEvent
- IntakeJob（fetch-canonical-issue）
- TransitionRecord

## 3. Factors（実装単位の候補）

| Factor | Kind | Notes |
|---|---|---|
| `ValidateSourceEvent` | action | schema / auth / allowlist |
| `ResolveSourceRouting` | action | productIds（任意）と GitHub target 解決 |
| `DeriveSourceEventKey` | function | 決定論的 key |
| `AcceptSourceEvent` | action | inbox + outbox の atomic receipt |
| `RegisterProduct` | action | 登録カタログ。本 program では port 提供、UI は後続可 |

## 4. Explicit boundary

`AcceptSourceEvent` の DB commit 後だけ `202 Accepted` を返す。外部 Backlog / GitHub API 完了は待たない。

## 5. Packages / runtime

| Concern | Target |
|---|---|
| HTTP receiver | `apps/api` |
| Domain decisions | `packages/domain` |
| Contracts | `packages/contracts` |
| Routing / registry ports | `packages/domain` + config adapters |
| Persistence | PostgreSQL transaction in `apps/api` infrastructure |

## 6. First Do slice

最初の実装計画は `AcceptSourceEvent` を核に、検証・routing・key 導出・atomic receipt・duplicate replay をまとめた最小検証可能単位とする。
