---
title: MVP は単一企業・複数プロダクト登録制（Primary Product なし）
status: accepted
accepted_at: "2026-12-10"
created: 2026-12-10
updated: 2026-12-10
sources:
  - docs/design/product/charter.md
  - docs/requirements/product-mvp/要求.md
---

# ADR-0004: MVP は単一企業・複数プロダクト登録制（Primary Product なし）

## Context

Alterock 第一利用者は Alterbooth。同一企業内で複数プロダクトの知識ホームを扱う必要がある一方、複数企業の契約・共同開発は後段とする。企業全体の単一 Primary Product を置くと振り分けが硬直する。

## Decision

- MVP のテナント境界は **単一企業**。
- **プロダクトは登録制（catalog）**で対等に追加・無効化できる。企業全体 Primary Product は設けない。
- 問い合わせ・GitHub Issue・回答は **企業内共有を既定**とし、プロダクトはホーム／絞り込み／ルーティング対象とする。
- 複数企業共同開発は境界のみ残し、MVP では実装しない。

## Consequences

### Positive

- 単一企業運用を単純に保てる
- プロダクト追加がコード分岐を増やさない
- 後段のマルチテナント拡張余地を残せる

### Negative / trade-offs

- 企業内共有が強すぎる場合の細粒度 ACL は後段
- 「プロダクト＝隔離壁」という誤解を用語・UI で防ぐ必要がある

## Facts

- Charter / PR-11–13 および product-scope 要求で合意済み

## Assumptions

- 初期登録プロダクトと接続先は運用設定で注入できる

## Open questions

- 初期プロダクト一覧と GitHub 転送先の具体値（Phase 0 / O-3 と連動）
