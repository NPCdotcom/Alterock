---
title: Phase 0 — Azure visible + one live webhook
kind: operations
status: agreed
agreed_at: "2026-12-10"
owner: project-team
updated: 2026-12-10
sources:
  - ../../design/product/charter.md
  - ../../requirements/product-mvp/要求.md
---

# Phase 0 — Azure visible + one live webhook

## 1. 合意要旨（2026-12-10）

Capability 単位の MVP 実装（ローカル Check · commit `695f904`）の次は、A〜D（smoke / authz / vector / push）を捨てず、**実運用を念頭にデバッグ可能な到達点**を先に置く。

| # | 合意 |
|---|------|
| Azure | ログイン文脈が AlterBooth のため、リソースは **AlterBooth 配下**で作成する想定 |
| Debug product | **Sikuttar** を Alterock 上のデバッグ用プロダクト文脈とする（knowledge home / allowlist / 絞込み） |
| Sikuttar 実体 | ローカル `D:\WorkSpaces\Sikuttar` · GitHub `NPCdotcom/Sikuttar`。Cloudflare 失敗談共有アプリ。**Backlog 連携は未実装** |
| Goals | **両方**: (1) Azure 上で画面が見える (2) 実 webhook が 1 件通る |
| 方針 | 運用可能な実装まで進める。捨て実装にせず、監査・冪等・product 境界は残す |

## 2. A〜D との関係

| 項目 | 位置づけ |
|------|----------|
| A smoke / E2E | Phase 0–1 の完了条件に包含 |
| B authz | Phase 0 後の必須ガード（招待ロール等）。最初の「見える」は限定公開でも可 |
| C push / PR | Phase 0 作業前または並行で推奨（共有・レビュー） |
| D vector | デバッグ運用が回ってからの実験枠 |

## 3. フェーズ分解

| Phase | 目的 | 完了の観察 |
|-------|------|------------|
| **0a Infra** | Bicep で `dev`（SWA · Functions · Postgres · Queue · Key Vault） | ポータルでリソースが見える · SWA URL が開く |
| **0b Host wiring** | 実 Postgres/Queue に api/worker を接続（コネクタは当面 mock 可） | health · 基本 UI が Azure 経由で応答 |
| **0c Live intake** | Backlog webhook → accept → worker の 1 件通し | ops 一覧または inquiry 照会で 1 件確認 |
| **0d Sikuttar product** | product 登録 · routing · GitHub 転記先設定 | Sikuttar 文脈で絞込み・転記先が一致 |
| **1+** | 認可締め · 実コネクタ安定化 · vector 実験 | 別計画 |

## 4. 対象外（Phase 0）

- 本番 Alterbooth 向け高可用・多リージョン
- Entra ID 本格化（SWA 招待ロールまでの暫定は可）
- Sikuttar Cloudflare アプリへの Backlog 埋め込み改修
- vector 本番採用判断

## 5. 未決（着手前に埋める）

| ID | 項目 | 推奨案 | 状態 |
|----|------|--------|------|
| O-1 | Azure サブスクリプション / RG 名 / リージョン | AlterBooth · Japan East · `rg-alterock-dev` | 未確定（サブスクリプション ID 未取得） |
| O-2 | Backlog `spaceKey` / `projectKey`（debug 起票口） | AlterBooth スペース内に debug プロジェクト新設 | **未確定** |
| O-3 | GitHub 転記先 repository | `NPCdotcom/Sikuttar` | 推奨 · **ユーザー確認待ち** |
| O-4 | Webhook 公開 URL / 秘密の保管 | Functions HTTPS + Key Vault | 実装時 |

## 6. 用語の切り分け（重要）

| 言葉 | 意味（本計画） |
|------|----------------|
| Sikuttar **プロダクト（Alterock）** | Alterock の登録プロダクト ID。知識ホーム・絞込み・routing 用 |
| Sikuttar **アプリ** | Cloudflare 上の失敗談共有 Web。Phase 0 で改修しない |
| Sikuttar **GitHub repo** | `NPCdotcom/Sikuttar`。コード置き場、および（合意すれば）Issue 転記先 |
| Backlog **起票口** | Alterock intake の入力。Sikuttar アプリとは別。space/project が必須 |

## 7. PDCA log

| Date | Note |
|------|------|
| 2026-12-10 | Phase 0 合意を文書化。アカウント境界は `account-boundaries.md` |
