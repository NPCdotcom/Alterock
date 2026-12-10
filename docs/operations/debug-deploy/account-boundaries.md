---
title: Account boundaries — what the agent knows and does not
kind: operations
status: agreed
agreed_at: "2026-12-10"
owner: project-team
updated: 2026-12-10
---

# Account boundaries — what the agent knows and does not

## 結論（先に）

**把握していません（ログインセッション・資格情報としては）。**  
エージェントはユーザーの Azure / Backlog / GitHub アカウントに **自動ログイン済みではありません**。知っているのは、リポジトリと会話で共有された **公開事実・方針** だけです。

## 知っていること（非秘密 · リポジトリ / 会話由来）

| 対象 | 把握内容 | 出典 |
|------|----------|------|
| GitHub Alterock | `https://github.com/NPCdotcom/Alterock` · local `main` ahead 1 (`695f904`) | git remote / commit |
| GitHub Sikuttar | `https://github.com/NPCdotcom/Sikuttar` · ローカル `D:\WorkSpaces\Sikuttar` | git remote / ファイル |
| Sikuttar 性質 | Cloudflare 失敗談共有 · Backlog 未連携 | Sikuttar README / charter |
| Azure 方針 | AlterBooth 文脈でリソース作成する想定 | ユーザー発言 2026-12-10 |
| Backlog 方針 | ログイン済み · **ソリューション未作成** | ユーザー発言 |
| スタック方針 | SWA · Functions · Postgres · Queue · Key Vault · Bicep | Alterock charter |

## 把握していないこと（例）

- Azure サブスクリプション ID · テナント ID · ポータルのログイン Cookie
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
2. Backlog: debug 用 `spaceKey` / `projectKey`（新規作成でも可）
3. GitHub: 転記先を `NPCdotcom/Sikuttar` にするかの Yes/No
4. （任意）`az account show` / `gh auth status` の結果を共有（秘密はマスク）
