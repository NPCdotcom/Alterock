---
title: Account boundaries — what the agent knows and does not
kind: operations
status: agreed
agreed_at: "2026-12-10"
owner: project-team
updated: 2026-12-28
---

# Account boundaries — what the agent knows and does not

## 結論（先に）

エージェントはユーザーの Azure / Backlog / GitHub に **常時ログイン済みではありません**。  
ポータル操作はユーザー承認付きブラウザ／CLI の範囲のみ。秘密はリポジトリに載せない。

## 知っていること（非秘密 · リポジトリ / 会話由来）

| 対象 | 把握内容 | 出典 |
|------|----------|------|
| GitHub Alterock | `https://github.com/NPCdotcom/Alterock` | git remote |
| GitHub Sikuttar | `https://github.com/NPCdotcom/Sikuttar` · ローカル `D:\WorkSpaces\Sikuttar` | git remote / ファイル |
| Sikuttar 性質 | Cloudflare 失敗談共有 · Backlog 未連携 | Sikuttar README / charter |
| Azure Phase 0（当面） | 個人無料サブ **`alterock-dev-personal`** · ID `0b450a21-6112-4fde-a986-848296e92c0e` · ディレクトリ `npcdotcomgmail.onmicrosoft.com` · Japan East · `rg-alterock-dev` · 後で AlterBooth 移設可 | 2026-12-10 案 A · `azure-dev-personal.md` |
| Azure 最終方針 | AlterBooth 配下が正。個人無料は **一時デバッグ境界** | ADR-0005 + O-1 更新 |
| Backlog 方針 | 試験用のプロジェクトを作成済み（2026-12-10 · [識別子](azure-dev-personal.md)） | O-2 |
| スタック方針 | SWA · Functions · Postgres · Queue · Key Vault · Bicep | Alterock charter |

## 把握していないこと（例）

- ポータルのログイン Cookie · パスワード
- Backlog の space / project 実 ID · API キー · Webhook 秘密
- GitHub PAT / App 秘密 · 組織の権限詳細（Code Owners 以外）
- Key Vault 内シークレット · `.env` の中身（読むべきでもない）
- 本番接続文字列

これらは **ユーザーが明示共有するか、対話中に `az` / `gh` 等をユーザー承認付きで実行した出力** でのみ得られます。チャットに秘密を貼る必要はなく、Key Vault / 環境変数注入を優先します。

## エージェントができること / できないこと

| できる | できない（追加承認なし） |
|--------|--------------------------|
| Bicep · 設定スケルトン · 手順書を書く | 勝手にクラウド課金リソースを作り続ける |
| ユーザーがログイン済み CLI の範囲で、承認付きコマンドを提案・実行 | ブラウザでユーザーのポータルに「すでに入っている」前提で操作する |
| mock のままホスト配線を進める | 秘密をリポジトリに commit する |
| 不足パラメータをチェックリスト化する | 未提示の Backlog project を推測して本番 webhook を張る |

## 運用ルール（Phase 0 以降）

1. 秘密はリポジトリ外（Key Vault · ローカル `.env` · CI secret）。commit 禁止。
2. 破壊的 / 課金の大きい操作は実行前にユーザー確認。
3. 「ログインしている」＝エージェントがセッションを共有している、ではない。都度 CLI / ポータルの状態を確認する。
4. Sikuttar / AlterBooth / Alterock のアカウント境界を設定名で混線させない（env プレフィックス · Key Vault 名）。

## 次にユーザー側で用意すると早いもの

1. Azure: 使うサブスクリプション表示名（または ID）· リージョン確定
2. Backlog: debug 用 `spaceKey` / `projectKey` → **済** `npcdotcom` / `SIKUTTAR`
3. GitHub: 転記先 `NPCdotcom/Sikuttar`（O-3 確定）
4. （次）Backlog プロジェクト webhook 登録（O-4 / 0d）
5. （任意）`az account show` / `gh auth status` の結果を共有（秘密はマスク）
