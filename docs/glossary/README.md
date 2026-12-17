# Glossary

用語の正本。書式: skill `doc-record` · テンプレ `skills/doc-record/assets/templates/glossary.md`。  
updated: 2026-12-17

Semantics: [DESIGN_SEMANTICS.md](../DESIGN_SEMANTICS.md)

## Kit seed terms（コピー可 · プロジェクトで拡張）

| Term | Layer | Short definition |
|------|-------|------------------|
| **object** | recognition | 仕様上の認識・分類・包含単位（反実在的）。コードの `class` と同義にしない |
| **factor** | factor | 世界状態への **影響の原子**（総称）。オブジェクトの部品ではない（E-25） |
| **function** | factor | 機能 — できること（capability） |
| **action** | factor | 作用 — 状態を変える変換 |
| **property** | factor | 性質 — 観測・計量可能な切片 |
| **process / flow** | process | 因子の順序・合成・駆動様式 |
| **catalog**（旧・registry） | design | 空核が影響単位を名付け・接続する **開拡張装置**。プラグイン class 表ではない |
| **open-core**（旧・OCP） | design | 核の契約は閉じ、世界は新しい因子・流れの段で開く。継承必須ではない |
| **registry/**（kit path） | infra | キット配置名。思想上のカタログ＝class 表を意味しない |
| **H5** | lifecycle | algorithm / factor 単位の PDCA（既定 1 因子＝影響の原子） |

## Entries

| Term | Layer | Alterock での定義 |
|------|-------|--------------------|
| **要求** | P1 | 利害関係者が必要とする価値・能力・境界。実装手段ではなく「なぜ／何が必要か」 |
| **要件** | P2 | 要求を満たしたと判定できる、検証可能な条件 |
| **capability / 必要能力** | H0→H1 | プロダクト要求を、独立して要求・要件化できる機能・システム単位へ分けたもの |
| **Backlog 起票者** | stakeholder | 問い合わせを Backlog に記録する人。Alterock の直接利用者とは限らない |
| **Alterock 直接利用者** | stakeholder | Alterock UI で検索・草案・レビュー・承認を行う社内利用者 |
| **tenant / 企業** | recognition | 契約・権限・collaboration 共有の企業境界。MVP は単一企業とし、複数企業の登録・共同開発は後段 |
| **product / プロダクト** | recognition | 登録制の知識ホーム／関連付け対象。企業全体の Primary Product は持たない。collaboration の硬隔離壁ではない |
| **product registry** | catalog | プロダクトを対等な登録エントリとして追加・無効化する装置 |
| **share policy / 共有設定** | property | resource kind ごとの共有範囲（企業 / プロダクト / 選択プロダクト）。MVP の inquiry・GitHub Issue・回答は企業共有を既定とする |
| **source routing** | relation | Backlog space / project の allowlist と、任意の登録プロダクト関連付け・転送先ルーティングを表す関係 |
| **cross-company product collaboration** | future | 複数企業が単一または複数プロダクトを共同開発する後段モデル |
| **inquiry / 問い合わせ** | recognition | Backlog の課題を起点に、同一企業内で回答完了まで追跡する論理単位。任意の登録プロダクト関連付けを持てる |
| **source event** | recognition | Backlog Webhook から受信する通知。正本本文ではなく処理開始の合図 |
| **idempotency / 冪等性** | property | 同じ論理入力を複数回処理しても、問い合わせ・GitHub Issue・副作用を重複させない性質 |
| **inbox** | process state | 受信イベントと処理済み識別子を永続化し、重複検出と再開に使う境界 |
| **job** | process state | 非同期処理の実行単位。状態・試行回数・冪等キーを持つ |
| **poison** | process state | 規定回数の再試行後も成功せず、自動処理から隔離して人の判断を待つ状態 |
| **eventual completion** | property | 受理済み処理が即時完了しなくても、最終的に成功または明示的失敗へ収束する性質 |
| **generation** | recognition | 同一の taxonomy・prompt・model・chunker から構築した検索索引の世代 |
| **レビュー器** | recognition | 一覧から問い合わせを選び、質問と草案を同じ画面で直して承認する骨格。見た目は後から差し替えられる |
| **SWA 招待ロック** | property | GitHub ログインだけでは入れず、招待ロール `agent` / `approver` を持つ開発メンバーだけが UI/API に入れる状態 |

## Terminology alignment（2026-12-09）

- Backlog Webhook は課題・コメント等の追加/更新を HTTP 通知する機構。Webhook 登録には管理者またはプロジェクト管理者権限が必要。正本: [Nulab Backlog API](https://developer.nulab.com/docs/backlog/) · [Add Webhook](https://developer.nulab.com/docs/backlog/api/2/add-webhook/)。
- Backlog API 認証は API key または OAuth 2.0。MVP の具体方式は connector 設定へ隔離する。正本: [Authentication & Authorization](https://developer.nulab.com/docs/backlog/auth/)。
- Azure Queue trigger は失敗を再試行し、規定回数後に `<queue>-poison` へ移す。重複配信は起こり得るため consumer は冪等にする。正本: [Queue trigger](https://learn.microsoft.com/azure/azure-functions/functions-bindings-storage-queue-trigger) · [Idempotent Functions](https://learn.microsoft.com/azure/azure-functions/functions-idempotent)。
