---
title: Outbox + Azure Queue を非同期の正とする
status: accepted
accepted_at: "2026-12-10"
created: 2026-12-10
updated: 2026-12-10
sources:
  - docs/design/product/charter.md
  - docs/requirements/product-mvp/要求.md
  - docs/design/systems/inquiry-intake-pipeline.md
---

# ADR-0001: Outbox + Azure Queue を非同期の正とする

## Context

問い合わせ受理から分類・転送・回答反映までは複数の外部 I/O と再試行を含む。同期 HTTP だけで完了を要求すると、Webhook タイムアウト・重複配信・部分失敗に弱い。

## Decision

- 受理の成功は **inbox/outbox への永続化**をもって返す（即時の下流完了を要求しない）。
- 下流処理は **outbox → Azure Queue（＋ Timer relay）** を正の非同期経路とする。
- Consumer は冪等とし、失敗は再試行後に poison へ隔離して人の判断を待つ。

## Consequences

### Positive

- Webhook / API の応答時間を短く保てる
- 重複配信と部分失敗を監査可能な状態機械で扱える
- ローカル（Azurite）と本番 Queue を同じ契約で交換できる

### Negative / trade-offs

- 最終完了は eventual；UI/運用は滞留・poison を観測する必要がある
- outbox lease 等の競合制御が必須

## Facts

- Azure Functions Queue trigger は失敗再試行と poison queue を持つ
- MVP の inquiry-intake 実装は outbox publisher / lease / relay を Check 済み

## Assumptions

- Queue / DB が一時不通でも、復旧後に収束できる運用を取る

## Open questions

- 本番の visibility timeout / max dequeue の具体値（infra 設定で確定）
