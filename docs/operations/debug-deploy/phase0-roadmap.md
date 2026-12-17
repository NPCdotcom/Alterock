---
title: Phase 0 — Azure visible + one live webhook
kind: operations
status: agreed
agreed_at: "2026-12-10"
owner: project-team
updated: 2026-12-12
sources:
  - ../../design/product/charter.md
  - ../../requirements/product-mvp/要求.md
---

# Phase 0 — Azure visible + one live webhook

## 0. 到達スナップショット（2026-12-12）

| Phase | 状態 |
|-------|------|
| 0a Infra | 到達（personal サブ · SWA/Functions 観測） |
| 0b Host wiring | Check pass |
| 0c Tenant/Product seed | Check pass |
| 0d Live intake | Check pass（webhook → ops inquiry） |
| 0e Routing | 観測あり（allowlist · GitHub target · product 絞込み） |
| 全体 | **L-Debug 到達** · 詳細は §8 PDCA · [`../../STATUS.md`](../../STATUS.md) |

企業接続（Alterbooth Azure）は後続。当面サブは [`azure-dev-personal.md`](azure-dev-personal.md)。  
追記 2026-12-17: SWA は招待ロールで開発メンバー限定にした（Alterbooth Go 前）。

## 1. 合意要旨（2026-12-10）

Capability 単位の MVP 実装（ローカル Check · commit `695f904`）の次は、A〜D（smoke / authz / vector / push）を捨てず、**実運用を念頭にデバッグ可能な到達点**を先に置く。

| # | 合意 |
|---|------|
| Azure | ログイン文脈が AlterBooth のため、リソースは **AlterBooth 配下**で作成する想定 |
| Debug product | **Sikuttar** を Alterock 上のデバッグ用プロダクト文脈とする（knowledge home / allowlist / 絞込み） |
| Sikuttar 実体 | ローカル `D:\WorkSpaces\Sikuttar` · GitHub `NPCdotcom/Sikuttar`。Cloudflare 失敗談共有アプリ。**Backlog 連携は未実装** |
| Goals | **両方**: (1) Azure 上で画面が見える (2) 実 webhook が 1 件通る |
| 方針 | 運用可能な実装まで進める。捨て実装にせず、監査・冪等・**tenant / product 境界**は残す |
| O-2 / O-3 | 当面 **Sikuttar** で確定（後からデバッグ環境・企業・プロダクトを追加可能にする） |
| 拡張 | 単一/複数企業 × 複数プロダクトを跨ぐ履歴を見据え、**デバッグ用ダミー企業を足せる**構造を先に固める |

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
| **0c Tenant/Product seed** | tenant · product カタログをデータとして持ち、ダミー企業 + Sikuttar を追加可能に | 設定/seed で 2 企業以上・複数 product を切替可能（UI は最小で可） |
| **0d Live intake** | Backlog webhook → accept → worker の 1 件通し（Sikuttar 文脈） | ops 一覧または inquiry 照会で 1 件確認 |
| **0e Routing** | allowlist · GitHub 転記先 · product 紐づけ | Sikuttar で絞込み・転記先が一致。別 product/tenant を後付けできる |
| **1+** | 認可締め · 実コネクタ安定化 · 本格 multi-company UX · vector | 別計画 |

## 4. 複数企業・複数プロダクト（方針）

### Facts（既存合意）

- Charter / MVP 要求: **本番想定は当面 Alterbooth 単一企業**。同一企業内の **複数プロダクト登録** は MVP 対象。
- 主要データは既に `tenant_id` を持つ。問い合わせ履歴は企業内共有が既定。
- **複数企業の契約・共同開発 UX は後段**（PR-13 境界のみ残す）。

### 今回の追加意図（2026-12-10）

デバッグでは「あとから企業やプロダクトを足せる」ことが必要。理由は、単一/複数企業を跨ぐ質問・応答履歴の検証を見据えるため。

### 推奨アプローチ（案 B · 推奨）

**フルな複数企業 SaaS（契約・請求・オンボーディング UI）を Phase 0 の前に完成させない。**  
代わりに次を Phase 0 に前倒しする:

1. **Tenant / Product を設定・seed データとして扱う**（コード分岐や単一定数に埋め込まない）
2. 初期 seed 例:
   - tenant `alterbooth`（本番想定）
   - tenant `debug`（ダミー企業 · 自由に壊せる）
   - product `sikuttar`（debug または alterbooth 配下のホーム）
3. intake / search / audit / ops は **常に tenantId（と任意 productId）でスコープ**
4. デバッグ環境の追加 = seed/設定の追記（新 tenant · 新 Backlog allowlist · 新 GitHub target）

これにより「複数企業向けの実装を先に」の意図（**境界を先に固める**）は満たしつつ、Azure で見える・1 件通すを遅らせない。

### 採らない案

| 案 | 理由 |
|----|------|
| A. 複数企業 UI/契約を完全実装してからデプロイ | Phase 0 が大幅遅延。Charter の後段範囲に踏み込みすぎる |
| C. 単一 tenant 固定でデプロイし後から掘る | 今回の「跨ぎ履歴」検証と逆行しやすい |

### 後段に残すもの

- 企業セルフ登録 · 契約 · 課金
- 複数企業が同一プロダクトを共同開発する共有モデル（PR-13 本体）
- 企業横断の単一 UI テナントスイッチャの本格 UX（最小切替は 0c で可）

## 5. 対象外（Phase 0）

- 本番 Alterbooth 向け高可用・多リージョン
- Entra ID 本格化（SWA 招待ロールまでの暫定は可）
- Sikuttar Cloudflare アプリへの Backlog 埋め込み改修
- vector 本番採用判断
- 複数企業契約フロー

## 6. 決定ログ / 未決

| ID | 項目 | 決定 / 推奨 | 状態 |
|----|------|-------------|------|
| O-1 | Azure サブスクリプション / RG / リージョン | **案 A**: 個人無料 `alterock-dev-personal` · ID `0b450a21-6112-4fde-a986-848296e92c0e` · Japan East · `rg-alterock-dev`（後で AlterBooth へ移設可） | **確定（当面）** · 詳細 `azure-dev-personal.md` |
| O-2 | Backlog debug 起票口 | **`npcdotcom` / `SIKUTTAR`**（個人トライアル · プロジェクト名 Alterock Sikuttar Debug） | **確定** |
| O-3 | GitHub 転記先 | **`NPCdotcom/Sikuttar`** | **確定** |
| O-4 | Webhook URL / 秘密 | SWA `/api/webhooks/backlog?secret=…` · Backlog プロジェクト Webhook「課題の追加」· HMAC/header/query 認証対応 | **確定（0d）** · secret は `.deploy/` のみ |
| O-5 | 複数企業の進め方 | 案 B（tenant/product seed · ダミー企業追加可能 · SaaS UI は後段） | **確定（方針）** |

## 7. 用語の切り分け（重要）

| 言葉 | 意味（本計画） |
|------|----------------|
| Sikuttar **プロダクト（Alterock）** | Alterock の登録プロダクト ID。知識ホーム・絞込み・routing 用 |
| Sikuttar **アプリ** | Cloudflare 上の失敗談共有 Web。Phase 0 で改修しない |
| Sikuttar **GitHub repo** | `NPCdotcom/Sikuttar`。コード置き場 **および転記先（O-3 確定）** |
| Backlog **起票口** | Alterock intake の入力。Sikuttar アプリとは別。space/project が必須 |
| **tenant（企業）** | 契約・権限・collaboration 共有の境界。debug 用に複数 seed 可 |
| **product** | 登録制ホーム。企業内に複数持てる。跨ぎ履歴の絞込みキー |

## 8. PDCA log

| Date | Note |
|------|------|
| 2026-12-10 | Phase 0 合意を文書化。アカウント境界は `account-boundaries.md` |
| 2026-12-10 | O-2/O-3 を Sikuttar で当面確定。O-5 を案 B（seed/境界先 · ダミー企業追加可）で確定。フル multi-company SaaS は後段 |
| 2026-12-10 | **0c Check pass**: tenant/product catalog seed（alterbooth · debug · sikuttar）· GET /api/catalog · ops 最小切替 |
| 2026-12-10 | O-1 案 A: 個人無料サブ `alterock-dev-personal` で Phase 0 開始。Bicep 骨格追加（Postgres 既定オフ） |
| 2026-12-10 | **0a bootstrap 成功**: RG/KV/Storage/SWA/Functions（Postgres なし）。SWA `brave-pond-074176f00.3.azurestaticapps.net` · Functions は eastasia（Japan East Y1 quota 0） |
| 2026-12-10 | **0b Check pass**: API `func-alterock-api-dev`（eastus）health/catalog · SWA Standard + linked backend · worker `func-alterock-worker2-dev`（westus2）· packaging は CJS（ESM indexing 失敗回避）· memory モード |
| 2026-12-10 | **O-2 確定**: Backlog `spaceKey=npcdotcom` · `projectKey=SIKUTTAR`（個人トライアル）。API app settings + webhook secret（`.deploy/` のみ · 未 commit） |
| 2026-12-10 | **0d / O-4**: native Backlog webhook 正規化 + 署名/query 認証 · Backlog Webhook 登録 · `SIKUTTAR-1` 課題追加 → 送信履歴 **HTTP 202**。ops 一覧は memory 分離のため空（Postgres 共有が次） |
| 2026-12-10 | **Postgres 有効化**: `psql-alterock-dev` B1ms · db `alterock` · `DATABASE_URL` on api/worker2 · migrate 成功 · jobs 永続。ops inquiry は worker fetch 完了待ち |
| 2026-12-10 | **0d Check pass**: worker queue parse hardening + stranded transport reclaim · `SIKUTTAR-2/3` → ops inquiry 表示。connector は当面 mock |
| 2026-12-10 | **0e 着手/観測**: `TENANT_ID=debug` · allowlist に `productIds=[sikuttar]` + `githubTarget=NPCdotcom/Sikuttar` · ops product 絞込み一致。deploy zip は npm deps + syncfunctiontriggers 必須 |
