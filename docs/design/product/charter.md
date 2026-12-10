---
title: Alterock — プロダクト charter
kind: design
phase: P0
scope_level: H0
status: agreed
agreed_at: "2026-12-09"
sources:
  - "共同コメント（本ファイル推敲ログ）"
  - "temp/nec-phase4.pptx §11–15（課題説明）"
  - "https://learn.microsoft.com/azure/azure-functions/functions-reference-node（TypeScript Functions v4）"
  - "https://learn.microsoft.com/azure/static-web-apps/authentication-authorization（SWA認証）"
  - "https://learn.microsoft.com/azure/static-web-apps/apis-functions（独立Functions連携）"
  - "https://learn.microsoft.com/azure/postgresql/extensions/how-to-use-pgvector（pgvector）"
  - "https://developer.nulab.com/docs/backlog/（Backlog API/Webhook）"
compiled_at: "2026-12-07"
compilation: 5
---

# Alterock — プロジェクト概要

> **状態**: `agreed`（2026-12-09 合意）。同日、単一企業・複数プロダクト登録制と企業内共有を MVP 要求として追加。複数企業共同開発は後段。残 TBD は実装中に確認・差し替え可。  
> **仕分け**: 本文＝合意草稿 / 台帳＝Fact·Assumption·TBD / 末尾＝推敲ログ。

## 0. メタ

| 項目 | 内容 |
|------|------|
| 正式名称 | Alterock |
| 通称・略称 | 不要（開発上必須ではない） |
| キャッチコピー | 不要（開発上必須ではない）。名称由来: Alternative Rock からの造語。「型に縛られないもう一つの選択肢」 |
| 一言ジャンル | 問い合わせ対応を支援する AI 活用 Web アプリ（社内エンジニア向け · 第一利用者像は Alterbooth） |
| 想定リポジトリ | https://github.com/NPCdotcom/Alterock （共同者参加済み） |
| 共同者 | NPC(NPCdotcom) , Takasaki(Takasaki-06) , tubo(waho75) , os7(fuwa-shacho) |
| 開発環境 | MVP のアプリ実装は TypeScript のみ（Node.js 24）。HTTP/Webhook を正、MCP は補助 |
| 配布形態 | Webアプリケーション |
| 公開範囲 | 限定。MVP の企業は Alterbooth 単一でよい。同一企業の複数プロダクトは登録制で扱い、問い合わせ・GitHub Issue・回答は企業内共有を既定とする。複数企業の共同開発は後段。他社利用に備えテナント境界も設計に残す |
| 期間 | **12月: MVP完成 + 仮想実践運用** · **1月: 企業と調整しながらブラッシュアップ → 中旬リリース** |

>

## 1. 一行説明

社内エンジニアが、Backlog 上の問い合わせを受けたとき、散在する過去知見を手がかりに回答案まで速く組み立てられ、レビューを経て返信までを短時間で終えられる。

スローガン（体験ゴール · プロダクト一行とは別）:

> 新人エンジニア社員が、質問を受けてから返すまでを **一日で** 達成できる。

計測定義（暫定）: Backlog 起票から Backlog 上の返信完了までのおおよその経過時間（厳密な営業時間換算ではない）。

用語メモ: 本チャーターでは **Alterock の直接利用者** と **Backlog 起票者（間接受益）** を分ける。「顧客」だけで両者を混同しない。

>

## 2. 背景・動機

実務上の動機:

- 問い合わせ対応フローに手作業が多く、リードタイムが長い（ベテラン目安 **約3日**、新人 **約4〜7日**）。
- 過去の質問・回答・やり取りが複数サービスに散らばり、探すコストが高い。
- 一連の作業、とくに **回答作成** に AI を使いたい（課題提示側の明示要望）。

現行フロー（As-Is）:

1. Backlog 起票者が質問を起票する  
2. 社内エンジニアが Backlog 内容を GitHub に転記する  
3. 過去の類似質問を探す  
4. 回答を作成する  
5. チーム内で回答レビューを受ける  
6. Backlog に回答を記載する  

現状の検索手段メモ: Microsoft Copilot 等による横断検索。

その背景にある考え:

- 転記や広域検索を人手のままだと時間・精度が落ちる。**データが動く段階**（例: Backlog→GitHub）で意味的ラベルを挟み、ラベルネットワークで検索する仮説。
- AI モデル選定より、**何を・どう使うか**（業務構造・内部 DB／ドキュメント設計）が効く、という仮説。
- 精度不足時はベクタ検索等を併用できる二系統が望ましい。

まとめ:

**「AIが実務を支援し、エンジニアは判断と品質保証に集中する」**

>

## 3. 誰のためのものか（利用者）

| 利用者 | 主な目的・状況 | 優先度 |
|--------|----------------|--------|
| 社内エンジニア（一次対応 · 新人を含む）· **第一想定: Alterbooth** | Alterock の直接利用者。受付〜返信の短縮 · 手作業削減 | 高 |
| 回答レビューをするチームメンバー | Alterock の直接利用者。判断しやすい材料とともに品質担保 | 高 |
| 社内の非エンジニア利害関係者（管理・運用など · 要確認） | 効果測定・運用状況の閲覧など。直接の回答作業はしない想定 | 中（要確認） |
| 将来の他社限定利用者（同じ課題を持つ組織のエンジニア） | 同様のフロー支援（契約・登録が別途必要） | 中（初版後。MVP は Alterbooth 単一） |
| Backlog 起票者（間接受益） | 返答が早く・安定する間接受益。Alterock の直接 UI 利用者ではない | **低**（セキュリティ上、直接露出を最小） |

非利用者（対象外）:

- Backlog 起票チャネル自体の置き換え
- 個人利用メインの外部サービス前提の構成
- **初版の参照対象外**: メール · Teams（チャット）
- Backlog 起票者向けの直接 UI / 公開画面

表示・モデレーション等の方向:

- 最終責任は人のレビュー・承認。AI は転記・検索・草案・（任意で）レビュー補助まで。
- レビュー時は、集めた根拠データも回答案と分けて提示し、判断しやすくする。
- Backlog 起票者へは承認済み回答のみが届く。草稿・根拠・内部ラベルは見せない。

> NPC: 既存がBacklogからの起票がフローの起点になっているだけで、このアプリケーションで外部利用者用のBacklog以外の独自ゲートを作成する必要はないかもしれません。ただし、デバッグ用を除きます。

## 4. 目的・非目的

| 目的（やること） | 非目的（やらないこと） |
|------------------|------------------------|
| 受付〜返信リードタイム短縮（目標感: 新人でも一日） | フロー全体の完全無人化（最終判断まで AI 任せ） |
| 転記・検索・草案・反映の一連を AI 支援する | 初版で Teams / メールまで横断検索すること |
| 意味的ラベルを本線にした検索ネットワーク | 広域 Copilot 検索の置き換えデモだけで終わること |
| 根拠データを伴う回答案の提示 | 一般向け SNS / 公開 Q&A 化 |
| 人が判断・品質保証に集中できる形 | セキュリティ無視の本番データ取り回し |
| （将来）他社限定利用に耐えるラベル構築・データ互換の自動化 | 初日からフルマルチテナント SaaS を完成させること |
| ラベル方式を先に単独評価し、その後ベクタ単独・併用を比較できること | ラベルとベクタを初版から同時実装し、各方式の効果を測れなくすること |
| フローを非同期化し、部分失敗でも全体が破綻しない堅牢性を持つこと | AI 思考・保守ジョブを同期連鎖させて一点障害にすること |
| 共有状態の更新を明示境界で行い、競合に耐えること（スレッドセーフ） | AI 推論中の暗黙更新や同時書き込みで索引・承認状態を壊すこと |

>

## 5. 成果物のイメージ

| 観点 | 想定 |
|------|------|
| 利用者から見える形 | 社内エンジニア向け Web アプリ。Backlog↔GitHub をまたぐ問い合わせ対応支援 |
| 主な入出力 | 入力: Backlog 質問（Webhook/MCP 等） / 出力: ラベル付き GitHub 起票、内部 DB 記録、類似知見、回答草案、レビュー材料、（承認後）Backlog 反映 |
| MVP（暫定合意） | **転記 · ラベル検索 · 回答草案 · Backlog 反映** まで。12月中に仮想実践運用まで行う |
| 初版の参照ソース | **Backlog（起票元）↔ Backlog（関連）および公式情報**。GitHub は転記先・作業面。Teams/メールは初版対象外 |
| 検索方式の段階 | MVP はラベル方式のみを計測。その後にベクタ単独・ラベル併用を比較実験 |
| 知識保守 | **標準機能**。ソース再取得、ラベル再分類、ベクター再生成、版切替、差分確認、ロールバックをシステムとして持つ。AI実行を許可する |
| 実行モデル | **非同期ジョブ中心**。受信・分類・生成・保守・反映を分離し、部分失敗でもフロー全体が破綻しない |

理想フロー（To-Be）:

1. Backlog 起票者: Backlog に質問を起票  
2. 受信（Backlog Webhook を正 / MCP は補助）→ Queue 投入 → AI が認識・**意味的ラベル化** → ラベルとともに GitHub 転記 + **内部 DB 記録**  
3. AI: ラベルネットワーク（および必要ならベクタ）で類似質問・ナレッジを検索  
4. AI: 根拠付き回答案を生成  
5. AI 補助 + エンジニア: **レビュー**（根拠データは別提示）· 人が承認  
6. AI/Worker: Backlog へ回答を反映（失敗時は承認済み草案を保持して再送）  

データ基盤の方向（仮説 · 設計詳細は未決）:

- 多ソース（過去質問・回答・ドキュメント・システム・プログラム・関数等）を一元管理する DB が必要。
- 重要度の異なるデータは `sensitivity` と列単位のマスキングで分離する。MVP の主ストアは PostgreSQL とし、列指向ストアは分析上の必要が実測できた後に追加する。
- 他社利用や先方 DB を直接見られない場合に備え、**ラベル構築・保守と既存データの互換化を自動化し標準機能化**する方針候補。
- 公式情報・実運用データが途中から加わっても差し替えられる、アダプタ境界を持つ構造とする。
- ラベル定義・埋め込みモデル・分割規則・プロンプトはすべて版を持ち、再構築結果を新しい generation に作成してから明示的に切り替える。更新途中の索引を検索へ露出しない。
- AI はラベル付与だけでなく、ラベルの追加・別名化・統合・分割・廃止候補、再分類、ベクター再生成を実行できる。ただし構造変更は差分・影響件数を提示し、人または承認済みポリシーが明示的に適用する。
- AI 思考・更新・保守を含む共有状態の変更は、ジョブ単位の明示境界と楽観的/悲観的ロック等で競合耐性を持つ。推論中の暗黙更新は禁止する。

>

## 6. 成功の目安

成功:

- 新人でも「受付→返信」が **一日** に近づく（起票〜返信完了の概算時間）。
- 手作業（とくに転記・検索・起草）が減る。
- エンジニアの主作業が判断と品質保証に寄る。
- 12月中に MVP と仮想実践運用を完了し、1月は企業との調整・ブラッシュアップを経て**中旬リリース**に間に合う。

失敗・避けたい状態:

- レビューなしで顧客へ回答が届く。
- 検索が広域ノイズのままで現行と大差ない。
- デモは動くが社内データ・セキュリティ方針で採用不能。
- ラベル基盤が手作業メンテ前提で、他環境へ移植できない。

測定できる指標:

- 起票〜返信完了の所要時間（現状目安 → 1日目標感）
- TBD: 転記/検索/起草の個別時間、レビュー差し戻し率、根拠提示の利用率 など

>

## 7. 制約・前提

| 種類 | 内容 | Fact / Assumption / TBD |
|------|------|-------------------------|
| 技術・言語・ランタイム | **MVP のアプリケーション実装は TypeScript のみ**。Node.js 24 LTS。連携は HTTP/Webhook を正、MCP は補助 | Assumption（採用） |
| プラットフォーム | Web。**ホスティング本線は Azure（提供環境）が現実的** | Assumption（方針寄り） |
| 期間・マイルストーン | 12月に MVP + 仮想実践運用 / 1月に企業調整・ブラッシュアップ / 中旬リリース | Assumption |
| 法務・ライセンス・公開範囲 | 限定公開。セキュリティ最優先。個人利用メインサービス不使用。他社利用時は契約・登録が必要 | Fact（方針） / 手続 TBD |
| 依存する外部サービス | Backlog · GitHub · 公式情報。Azure · Zoom 準備可。Microsoft 系活用。初版は Teams/メール非対象 | Fact + Assumption |
| 共同作業基盤 | GitHub | Fact |
| リポジトリ・レビュー | `NPCdotcom/Alterock`。共同者参加済み。Sikuttar と同様の権限構造を基準とし、レビュー経験のある NPC を基点とする | Fact + Assumption |
| 認証・承認 | Azure Static Web Apps の GitHub 認証 + 招待ロール。`agent` / `approver` の2ロール。顧客反映は人の承認必須 | Assumption（採用） |
| 環境 | `dev` / `prod` の2系統。Azure Japan East 第一候補。本番秘密情報は Key Vault | Assumption |
| データ | Azure Database for PostgreSQL + JSONB + pgvector。主要表に `tenant_id` / `sensitivity`。ベクター機能は搭載するが検索利用は実験ゲートで切り替える | Assumption（採用） |
| AI | Azure OpenAI の企業利用可能な1モデル系統を第一候補。モデル・プロンプト・タクソノミ・分割規則を版管理 | Assumption（採用） |
| 予算 | MVP は無料枠・最小 SKU・安価モデル。企業側の本運用は年百万円超級を避ける方向 | Assumption |

### 7.1 TypeScript-only アプリケーション技術ベースライン（仮決定）

| 層 | 採用 | 理由・境界 |
|----|------|------------|
| リポジトリ | pnpm workspaces（monorepo） | Web/API/worker/共有契約を同じ TS 型で管理 |
| Web | React + Vite + TypeScript / Azure Static Web Apps | SPAとして安定構成。Next.js hybrid previewへの依存を避ける |
| API・Worker | Azure Functions v4（Node.js 24 / `@azure/functions`） | HTTP・Queue・Timerを同じTSで実装。UIから独立して再試行・保守ジョブを動かせる |
| API境界 | REST + JSON / Zod schema | Backlog・GitHub・管理UIから利用しやすく、実行時検証と型を同期 |
| DB | Azure Database for PostgreSQL / Drizzle ORM / `pg` | SQL制約・監査・版管理を明示。JSONBで未確定な外部データを吸収 |
| ベクター | PostgreSQL `pgvector` | 同一DB内に搭載し、feature flagで検索利用を停止・開始できる |
| 非同期処理 | Azure Queue Storage + Functions Queue Trigger | 転記・分類・生成・再索引を分離。失敗をpoison/再試行境界へ送る |
| 定期保守 | Functions Timer Trigger | ソース同期・ドリフト検査・再索引候補作成を定期実行 |
| 認証 | SWA GitHub認証 + 招待ロール | 企業確認前でも共同者を限定できる。Entra IDはidentity adapter差替えで後付け |
| 秘密情報 | Managed Identity優先 / 非対応先のみ Key Vault | Azure内の共有秘密を減らし、Backlog/GitHub資格情報のみ集中管理 |
| テスト | Vitest + Playwright | TS内の単体/契約/主要フローE2Eを分離 |
| IaC | Bicep | Azure構成をパラメータ化し、サブスクリプション・リージョンを後から差替可能 |

構成規則:

- アプリケーションの実行ロジックは TypeScript に限定する。Bicep と SQL migration は宣言的な構成・スキーマ資材として扱う。
- `apps/web`、`apps/api`、`apps/worker`、`packages/domain`、`packages/contracts`、`packages/connectors`、`packages/knowledge-maintenance` を基本境界とする。
- Backlog / GitHub / 公式情報 / identity / AI / embedding は adapter 契約の外側に置き、企業確認後の資格情報・サービス差替えで domain を変更しない。
- 状態変更は HTTP 受信、Queue job開始、承認、generation切替、削除の明示境界でのみ確定する。AI推論中の暗黙更新は禁止する。
- 問い合わせ対応フローと知識保守フローはいずれも非同期化する。同期APIは受理・照会・承認指示に留め、長時間のAI/再索引は Queue/Worker へ渡す。
- 共有状態（案件、ラベル割当、generation pointer、承認状態、job）の更新は冪等キーと排他境界を持ち、同時実行でも壊さない。

共同開発の進め方:

- まず動く状態。ただし初期から最低限のセキュリティは優先。
- 技術選定は第一利用者 Alterbooth を念頭に置く。
- 細かいマイルストーンは機能単位・実験単位で決める。
- MVP 完成までは低コストを優先し、審査後に高度化・本格利用へ進む。

>

## 8. 主要要素（名前だけ · のち H1）

- 問い合わせ（Backlog 起票）
- 受信（Webhook / MCP）
- 意味的ラベル（認識・付与）
- GitHub 転記（Issue 等 · ラベル同伴）
- 内部ナレッジ DB（ラベルネットワークの器）
- 類似検索（ラベル本線 · ベクタ予備）
- 公式情報インデックス
- 回答草案生成
- レビュー材料提示 · 人の承認
- Backlog への回答反映
- 知識保守面（同期 · ラベル保守 · 再分類 · 再ベクター化 · generation切替 · ロールバック）
- 保守ポリシー（AI自動実行範囲 · 人の承認境界 · 予算上限）
- 非同期ジョブ境界（受理 · 再試行 · poison · 再開）
- 共有状態の排他・冪等（案件 · 索引 · 承認 · job）
- （将来）テナント登録 · ラベル構築/互換の自動化

>

## 9. 参考・類似・差別化（任意）

| 参考・競合・類似 | 取りたい点 | 避けたい点 |
|------------------|------------|------------|
| 現状: 人手転記 + Copilot 広域検索 | 既存 Backlog/GitHub に乗れる | 広域ノイズ · 精度/時間の悪化 |
| 一般ヘルプデスク AI | 草案 · ナレッジ参照 | 無人で顧客送信 |
| AGENTS.md / `.agents` 的な整え方 | 目的適合の構造・内部ドキュメント | テンプレ置きだけで業務が変わらない |

差別化の芯:

転記時点の意味的ラベル化とラベルネットワーク検索により、モデル名より **使い方の構造** で効かせる。人は承認に集中する。

>

## 10. 用語・ドメインメモ（任意）

| 用語 | 仮の意味 |
|------|----------|
| Alterock | 本プロダクト名 |
| tenant / 企業 | 契約・権限・collaboration 共有の企業境界。MVP は単一企業 |
| product / プロダクト | 登録制の知識ホーム／関連付け対象。企業全体の Primary Product は持たない |
| product registry | プロダクトを対等に登録・無効化するカタログ |
| share policy | 資源種別ごとの共有範囲。inquiry / GitHub Issue / 回答は企業共有を既定 |
| cross-company product collaboration | 複数企業が単一／複数プロダクトを共同開発する後段モデル |
| 問い合わせ対応フロー | Backlog 起票〜転記〜検索〜草案〜レビュー〜返信 |
| 意味的ラベル | 質問・ドキュメント・関数等への意味タグ。検索の結節 |
| ラベルネットワーク | 同一/関連ラベルで結んだ参照関係 |
| タクソノミ | 利用可能なラベル、その意味、別名、関係、状態を版管理した定義 |
| generation | 同じ定義・モデル・分割規則から一括構築した検索索引の世代。完成後に active を切り替える |
| 再分類 | タクソノミ更新後、既存文書のラベル割当を作り直す処理 |
| 再ベクター化 | 埋め込みモデル・分割規則・原文変更時にベクターを再生成する処理 |
| 知識保守面 | ソース同期から索引切替・ロールバックまでを管理する標準システム |
| 回答草案 | AI の返信案。顧客送付前に人の承認が必要 |
| レビュー材料 | 草案とは別に提示する根拠・参照データ一式 |
| 公式情報 | 製品/サービスの公式ドキュメント類（範囲は OQ） |
| Alterock直接利用者 | 社内エンジニア等、Alterock UI を操作する人 |
| Backlog起票者 | Backlog に問い合わせを書く人。間接受益であり直接UI利用者ではない |
| As-Is / To-Be | 現行フロー / AI 支援後の理想フロー |

>

## 11. Recognition / Factors（任意）

| Recognition（認識） | Factors（機能·作用·性質） |
|---------------------|---------------------------|
| 問い合わせ | Backlog 起票 / Webhook·MCP で受信できる / 対応の起点 |
| 受信パイプライン | 即時受理して Queue へ渡す / ラベル化してから転記する / DB にも残す / 失敗時の再試行が要る |
| 意味的ラベル | AI が付与 / 検索の主キー的役割 / 保守・互換の自動化が標準機能 |
| 転記 | Backlog→GitHub / ラベル同伴 / 人手から AI へ移す対象 |
| ナレッジ DB | MVP は PostgreSQL + JSONB + pgvector / `tenant_id`・任意の `product_id`・共有設定・`sensitivity` / 列指向は実測後に評価 |
| 類似検索 | ラベル本線 / ベクタは feature flag / 初版ソースは Backlog+公式情報 |
| タクソノミ版 | ラベル追加・別名・統合・分割・廃止 / AIが候補作成可 / 構造変更は明示適用 |
| 索引 generation | label/vectorを世代単位で構築 / 検証後にactive切替 / 旧世代へロールバック可 |
| 保守ジョブ | ingest・classify・reclassify・embed・reindex・purge / Queue駆動 / 冪等・監査対象 |
| AI保守者 | ドリフト検出・変更案・再処理を実行可 / 予算・信頼度・承認ポリシー内に限定 |
| 非同期フロー | 受信・分類・生成・保守・反映を分離 / 部分失敗でも再開可能 / poison境界を持つ |
| 共有状態境界 | 案件・割当・generation pointer・承認・job を明示更新 / 競合耐性・冪等必須 |
| 回答草案 | 生成される / 根拠付きが望ましい / 単独では Backlog 起票者へ送らない |
| 承認 | 人が行う / レビュー材料を併せ見る / AI はレビュー補助まで |

>

## 12. Open questions

以下はユーザーが基本方針として了承した**採用済み作業仮説（Assumption）**。企業側確認や実験結果で値・adapterを差し替えるが、開発境界は維持する。

### A. 採用済み（プロダクト方針）

- リポジトリは `https://github.com/NPCdotcom/Alterock`。共同者参加済み。Sikuttar と同様のレビュー構造を基準とし、NPC をレビュー基点とする。
- 12月に MVP + 仮想実践運用、1月に企業調整・ブラッシュアップ、中旬リリースを目指す。
- MVP は Alterbooth 単一企業で利用する。主要データに `tenant_id=alterbooth` を持たせ、複数企業の登録 UI や契約フローは作らない。
- 同一企業の複数プロダクトは登録制で MVP 対応する。企業全体の単一 Primary Product は設けない。問い合わせ・GitHub Issue・回答は企業内共有を既定とし、登録プロダクトは関連付けと知識ホームとして使う。共有設定と GitHub 転送先は設定で変えられる。
- 複数企業が単一または複数プロダクトを共同開発する形態は後段要求とし、MVP では実装しないが拡張余地を残す。
- 検索はラベル方式だけを先に評価し、その後ベクタ単独・併用を比較する。
- 公式情報・実チケットは途中導入できるアダプタ境界を持たせ、データ到着前でも仮想運用できるようにする。
- MVP 完成までは無料枠・最小 SKU・安価なモデルを優先。審査後に高度化する。
- 実チケットは検証利用可。本格的な運用データ投入は成果確認後。
- レビューは Alterock を承認操作の正とし、GitHub / Backlog へディープリンクして併用する。
- Alterock の直接利用者は社内エンジニアを中心とする。Backlog 起票者は間接受益で優先度低。社内非エンジニア利害関係者の有無は要確認。
- 一連のフローと知識保守は非同期化し、AI思考・更新を含む共有状態更新は競合耐性を必須とする。

### B. 実装の推奨作業仮説

1. **認証・認可**  
   Azure Static Web Apps の GitHub 認証と招待ロールを MVP 本線とする。ロールは `agent`（草案作成・編集）と `approver`（顧客反映の最終承認）の2種。同一人物の兼任は可。identity adapter を介し、企業確認後に Entra ID へ差し替え可能にする。

2. **環境分割**  
   MVP は `dev` と `prod` の2系統。Azure Japan East を第一候補とし、本番シークレットは Key Vault、ローカル開発は非コミット環境変数で扱う。12月時点では staging を増やさない。

3. **Backlog 接続**  
   サーバ側イベント源は Webhook を正とし、MCP は手動操作・検証・補完に使う。対象スペース/プロジェクトを明示リストで制限する。

4. **GitHub 接続**  
   転記先は設定でカスタマイズする。推奨既定は企業共有 repository とし、必要なら登録プロダクト上書きや明示 target を設定できる。初期設定の一つに `NPCdotcom/Alterock` を使える。Issue テンプレに Backlog URL、内部 UUID、任意の登録プロダクト関連付け、意味的ラベル、処理状態を固定項目として持つ。受理後の転送先は問い合わせに保存し、設定変更で既存問い合わせを移動しない。

5. **ID 対応・冪等性**  
   内部 UUID を正とし、`tenant_id + backlog_project + backlog_issue_key` を一意にする。Backlog project は企業 allowlist で受理可否を決め、ルーティング設定で GitHub target を決める。登録プロダクト関連付けは任意。allowlist 外、または転送先を一意に決められない通知は問い合わせを作らない。GitHub Issue 参照も一意に保存し、Webhook 再送は既存レコードへ統合して二重転記を防ぐ。

6. **ラベル体系**  
   チームが登録プロダクトをホームとして10〜30語程度の初期タクソノミを用意し、AI が候補付与、人がレビュー時に修正できる形にする。タクソノミはホーム単位で版管理し、共有設定で企業内公開範囲を変えられる。AI に追加・別名化・統合・分割・廃止候補の作成と再分類を許可する。

7. **ナレッジ DB**  
   Azure Database for PostgreSQL + JSONB + pgvector を採用する。全主要表に `tenant_id` と `sensitivity` を持たせ、inquiry / answer は企業共有を既定とする。知識・ラベル・generation は登録プロダクトをホームとし、共有設定を持てる。顧客名・本文原文等を秘匿対象としてアプリ層でマスクする。pgvector は初期から搭載するが、検索経路への接続は feature flag で制御する。

8. **プロンプト・モデル運用**  
   Azure OpenAI の企業利用可能な1モデル系統に固定する。プロンプト・タクソノミ・埋め込みモデル・chunker の各バージョンを生成物へ記録し、旧版から再現・再処理できるようにする。

9. **失敗時の境界 / 非同期堅牢性**  
   Azure Queue Storage と永続 job record を併用して再試行し、指数バックオフを行う。未投入 job は Timer が照合して再投入する。ラベル/生成失敗は「要人手」、Backlog 反映失敗は承認済み草案を保持して再送可能にする。失敗時に自動で Backlog 起票者へ送信しない。フロー全体を同期連鎖させず、各段階を独立に再開できるようにする。

10. **観測・監査**  
    MVP から構造化ログと承認監査（誰が・いつ・どの草案を送ったか）を残す。起票〜承認/返信時間を企業管理者向けダッシュボードに集計し、個別本文は権限で非表示にする。

11. **保持・削除**  
    問い合わせ・草案・監査ログに保持期限と削除状態を持たせる。具体期間は企業確認待ちだが、削除処理を後付け不能にしないデータモデルを MVP から採用する。

12. **ラベル／ベクター更新・保守（標準機能）**  
    `ingest`、`classify`、`reclassify`、`embed`、`reindex`、`purge` を同じ job 契約で実行する。ソース本文の content hash、taxonomy version、prompt version、embedding model version、chunker version を比較し、必要な対象だけ再処理する。構築先はホーム単位の新 generation とし、整合性・件数・検索評価を通過後にそのホームの active pointer を切り替える。共有設定に従って企業内から参照できる。旧 generation は一定期間保持して即時ロールバック可能にする。

13. **AIによる保守**  
    AI はドリフト検出、タクソノミ変更案、ラベル再割当、再ベクター化、影響分析を実行できる。文書単位のラベル割当は承認済みポリシー内で自動適用可。タクソノミ構造変更と active generation 切替は、差分・影響件数・評価結果を提示して人または明示的な自動承認ポリシーが決定する。全操作を監査する。

14. **スレッドセーフ / 競合耐性**  
    案件状態、ラベル割当、generation pointer、承認状態、job 状態の更新は冪等キーと排他境界（行ロック / 条件付き更新 / 単一writer規則など）を持つ。AI推論中の暗黙更新は禁止し、同時実行されても索引や承認状態を壊さない。

### C. 運用の推奨作業仮説

- **オンボーディング**: MVP は単一企業固定。複数企業の契約・セルフ登録・共同開発は後段。複数プロダクト登録と共有／ルーティング／GitHub 転送先設定は管理操作で追加・変更でき、schema やコードの分岐を増やさない。
- **運用当番**: MVP は開発チーム共有。障害は GitHub Issues に起票し、緊急同期は既存 Zoom を使う。正式オンコールは本運用前に企業側と決める。
- **変更管理**: 手動・Timer・ソースイベント・AIドリフト検出のいずれからも保守 job を起動できる。公式情報は URL リスト + 取得アダプタ、または手動投入で差し替え可能にする。更新は generation 単位で検証してから切り替える。
- **レビュー UI**: Alterock が承認の正。GitHub / Backlog は経緯確認・作業面として併用し、顧客反映ボタンは Alterock だけに置く。
- **効果測定**: 契約企業の管理者向けに、起票〜返信時間、各工程時間、差し戻し率を集計する。顧客本文や個人別ランキングは既定で公開しない。

### D. 企業確認を後回しにするための仮決定

| 未確認事項 | 開発を止めない仮決定 | 企業確認後の差替え境界 |
|------------|----------------------|------------------------|
| 公式情報 | URL/ファイルを投入できる `SourceAdapter` + 合成データ | 接続設定・取得ポリシーのみ差替え |
| Backlog 対象・権限 | mock connector と固定fixtureで開発。実接続は明示 allowlist | tenant connector設定・Key Vault secret |
| Azure 契約・リージョン | Bicep parameterの既定を Japan East。ローカル/低SKUで開発 | subscription / region / SKU parameter |
| 認証主体 | SWA GitHub認証 + 招待ロール | `IdentityAdapter` を Entra ID 等へ差替え |
| 機密区分 | `public / internal / confidential / restricted` の4段階。実データは既定 `confidential` | テナント別分類・マスキング規則 |
| 保持期間 | 原文・草案90日、通常ログ30日、承認監査1年を暫定値とする | tenant retention policy |
| 障害連絡・時間帯 | GitHub Issue + Zoom、best-effort。SLAなし | tenant operations policy |
| 予算 | 開発は月額上限を低く設定し、80%通知・100%で非必須AI job停止 | tenant budget policy / Azure Budget |

企業確認がなくても **mock/合成データでMVPと仮想実践運用を完了できる** ことを要件とする。一方、実資格情報・実顧客データ・本番送信は、接続先・権限・機密区分の確認なしに有効化しない。

### E. 実験後に判定 / 残確認（今は決め切らない）

- ラベル方式が現行 Copilot 横断検索より改善した、と判定する評価セット・閾値は？
- ベクタ単独・併用へ進む条件は何か？
- 列指向ストアを追加するほどの分析・秘匿要件が実際にあるか？
- 社内の非エンジニア利害関係者は誰か。ダッシュボード閲覧のみか、承認権限も持つか？

## Facts / Assumptions

| 種別 | 内容 | 根拠・誰が |
|------|------|------------|
| Fact | プロダクト名は Alterock | NPC |
| Fact | 共同者: NPC, Takasaki, tubo, os7 | メタ |
| Fact | Web アプリ · 公開範囲は限定 | メタ |
| Fact | As-Is 6 ステップ | nec-phase4 §12 · Takasaki |
| Fact | 課題3点（手作業·散在·回答作成へのAI） | nec-phase4 §13 |
| Fact | To-Be（AI支援 + 人承認） | nec-phase4 §14 |
| Fact | Azure 環境（招待可）· Zoom を準備できる | nec-phase4 §15 |
| Fact | 共同開発は GitHub | NPC |
| Fact | リポジトリは `https://github.com/NPCdotcom/Alterock`、共同者参加済み | NPC |
| Fact | 個人利用メインサービス不使用 · セキュリティ最優先 | Takasaki |
| Assumption | リードタイム現状 3日 / 4–7日、目標感 1日 | Takasaki |
| Assumption | 「一日」≒ Backlog 起票〜返信完了の概算（厳密な営業時間ではない） | NPC |
| Assumption | 通称・キャッチコピーは開発上必須ではない | NPC |
| Assumption | MVP は転記·検索·草案·反映まで含む | NPC |
| Assumption | ホスティング本線は Azure が現実的 | NPC |
| Assumption | まずラベル方式のみを評価し、その後ベクタ単独・併用を比較する | NPC |
| Assumption | 初版参照: Backlog↔Backlog + 公式情報。メール対象外。Teams は初版対象外 | NPC |
| Assumption | 受信の正は Backlog Webhook。MCP は手動・検証補完。ラベル化 → GitHub 転記 + 内部 DB | NPC + 第3回推奨 |
| Assumption | レビューを目標に置き、根拠データは草案と別提示 | NPC |
| Assumption | 技術選定は Alterbooth 単一企業を念頭にしつつ、主要表の `tenant_id` で複数企業境界を残す | NPC + 第3回推奨 |
| Assumption | 同一企業の複数プロダクトは登録制で MVP 対応。企業全体の Primary Product は持たない。inquiry / GitHub Issue / 回答は企業共有を既定 | NPC（2026-12-09） |
| Assumption | GitHub 転送先は設定でカスタマイズ可能。推奨既定は企業共有 repository | NPC（2026-12-09） |
| Assumption | 複数企業が単一／複数プロダクトを共同開発する形態は MVP 後。MVP は拡張余地だけ残す | NPC（2026-12-09） |
| Assumption | MVP のアプリ実装は TypeScript のみ。Node.js 24 / React+Vite / Azure Functions v4 / pnpm monorepo | NPC + 第4回仮決定 |
| Assumption | 12月 MVP + 仮想実践運用、1月企業調整・改善、中旬リリース | NPC |
| Assumption | MVP 認証は SWA GitHub認証 + 招待ロール、`agent` / `approver` の2ロール | 第4回仮決定 |
| Assumption | MVP 環境は `dev` / `prod`、Azure Japan East 第一候補、秘密情報は Key Vault | 第3回推奨 |
| Assumption | MVP DB は PostgreSQL + JSONB + pgvector。ベクター検索は feature flag で段階導入 | 第4回仮決定 |
| Assumption | 内部 UUID と Backlog 課題キーの一意制約で冪等性を担保 | 第3回推奨 |
| Assumption | 10〜30語の初期タクソノミ + AI候補付与 + 人修正。AIによる構造保守も許可 | NPC + 第4回仮決定 |
| Assumption | Azure OpenAI 1系統を第一候補とし、prompt/taxonomy/model/chunkerを版管理 | 第4回仮決定 |
| Assumption | Azure Queue Storage + job record + Timer照合で再試行し、失敗時は自動送信しない | 第4回仮決定 |
| Assumption | ラベル/ベクター保守は標準機能。generation構築→評価→明示切替→ロールバック | NPC + 第4回仮決定 |
| Assumption | 実チケットは検証可。本格運用投入は成果確認後 | NPC |
| Assumption | 保持・削除機能、承認監査、企業管理者向け効果測定を MVP のデータモデルから考慮 | NPC + 第3回推奨 |
| Assumption | レビューは Alterock が承認の正、GitHub / Backlog を併用 | NPC + 第3回推奨 |
| Assumption | MVP は低コスト優先。審査後に高度化・本格利用 | NPC |
| Assumption | 企業未確認値は §12 D の仮決定で mock/parameter/policy 化し、開発を止めない | NPC + 第4回仮決定 |
| Assumption | Alterock 直接利用者は社内エンジニア中心。Backlog 起票者は間接受益で優先度低 | Takasaki · NPC |
| Assumption | 社内の非エンジニア利害関係者が利用者に含まれる可能性あり（要確認） | Takasaki |
| Assumption | 一連フローと知識保守は非同期化し、部分失敗でも再開可能にする | NPC |
| Assumption | AI思考・更新・保守を含む共有状態更新は競合耐性（スレッドセーフ）必須 | NPC |
| TBD | 社内非エンジニア利害関係者の具体ロールと権限 | — |
| TBD | ラベル評価閾値 · ベクタ移行条件 · 列指向追加条件（§12 E） | — |

## 次

- [ ] `status: agreed` のユーザー最終確認
- [ ] 社内非エンジニア利害関係者の有無・権限を確認
- [ ] P1 でラベル検索評価・保守generation・非同期堅牢性・企業設定差替えを要求へ落とす
- [ ] §12 E（実験判定）の評価セット・閾値を実験計画へ落とす
- [ ] `docs/requirements/<slug>/要求.md`

---

## 推敲ログ（編纂元 · 消さない）

### 第1回まで（要約保管）

- 名称 Alterock · 共同者4名 · Web/限定 · As-Is/To-Be · 課題3点 · Azure/Zoom · TS初期 · セキュリティ優先 · ラベル仮説 等（詳細は git 履歴および下記）

### メタ周り（NPC · 初期）

> NPC: 名前は「Alterock」…（Alternative Rock 造語 · 型に縛られない選択肢 · 意味的ラベル検索に由来）  
> NPC: 検索と回答の流れが重点。質問とシステム/関数/回答のラベリング。転記時に AI ラベルを挟み広域検索を避ける。ラベル不足時はベクタ併用。レビューも AI 委託しうる。モデルより構造・内部ドキュメントが重要。

### 一行・背景（Takasaki）

> Takasaki: スローガンは新人でも一日。目的は効率化（3日/4–7日）。フロー6手。課題は手作業·散在·回答AI。現状 Copilot 横断。

### 制約（Takasaki · NPC）

> Takasaki: 言語制限なし（C#主流等）。GitHub·Microsoft·Azure。個人向けサービス禁止。セキュリティ最優先。AIは主流。  
> NPC: 初期 TS。まず動く+最低限セキュリティ。共同開発は GitHub。公開先は未定→後に Azure 現実的とコメント。

### 第2回追記（NPC · Recognition / OQ）

> NPC: 問い合わせ→転記は Backlog MCP から Webhook 受信、その時点で AI ラベル化し GitHub 転記、内部 DB にも記録。  
> NPC: 類似検索のため多情報を一元管理する DB が必要。整然としたシリアル管理と列指向による秘匿データの分離。セキュリティ面。複数サービス·重要度混在には列指向が適する。保存は列指向、処理は一次的に疑似行指向の区別もあり。  
> NPC: 複数企業利用や先方 DB を見られない場合に備え、認識ラベルの構築·保守や既存データ互換化を自動化し標準機能へ。  
> NPC: MVP は転記/検索/草案/反映が最低限必要。技術選定は Alterbooth を念頭。MCP 想定。他社限定利用なら契約·登録が必要。  
> NPC: 通称·キャッチは必須ではない。Azure 本線は現実的。ラベル本線→ベクタフォールバックの道順は良い。  
> NPC: メール対象外。Teams も初版対象外。まずは Backlog↔Backlog および公式情報。  
> NPC: 「一日」は起票から返信完了のおおよそ。厳密な営業時間ではない。  
> NPC: レビューのみを目標に。判断しやすいよう集めたデータは別に提示すべき。  
> NPC: 最終完成（リリース）は1月中旬。大まかには12月中完成目安。細かくは機能単位·実験で考えたい。

### 第3回追記（NPC · OQ）

> NPC: リポジトリは `https://github.com/NPCdotcom/Alterock`。共同者参加済み。権限は Sikuttar 同様を基準とし、コードレビュー経験のある NPC を基点にする。  
> NPC: 12月中に MVP と仮想実践運用。1月は企業との調整をしながらブラッシュアップ。  
> NPC: 他社利用へ柔軟な設計を求めるが、初期利用対象は Alterbooth 単一でよい。  
> NPC: ラベルのみを先に計測し、後からベクタのみ・併用を比較したい。  
> NPC: MVP までは低コスト優先。審査後に高度化し、企業側は年百万円超級でなければ許容感がある。  
> NPC: 検証に実チケットを使ってよい。本格運用データは成果後。保持・削除はセキュリティ機能として必要。  
> NPC: 他社オンボーディング、運用当番、再インデックスは要議論。管理画面で効果測定し、公開範囲に注意。レビュー UI は Alterock と GitHub / Backlog の併用がよい。

### 第3回推奨（作業仮説）

- GitHub OAuth + collaborator 制限、`agent` / `approver`、`dev` / `prod`。
- Webhook を受信の正、内部 UUID と一意制約、DB outbox で冪等・再試行。
- PostgreSQL + JSONB を MVP DB とし、列指向は実測後。全主要表に `tenant_id` / `sensitivity`。
- 小さな固定タクソノミから開始。Azure OpenAI 1系統、プロンプト/タクソノミ版管理。
- Alterock を承認操作の正とし、承認監査・保持削除・効果測定を初期データモデルから考慮。

### 第4回追記・仮決定（NPC + 編纂）

> NPC: OQ は基本的に推奨でよい。MVP は TypeScript のみで技術選定する。  
> NPC: ラベルとベクターの更新・保守を標準システムとして搭載し、柔軟性を担保する。AI が保守を行ってよい。  
> NPC: 企業確認は難しいため、柔軟性を維持できる範囲は現実的な仮決定で開発を進める。

- React + Vite + Azure Static Web Apps、Azure Functions v4、PostgreSQL + pgvector、Queue/Timer を TypeScript アプリのベースラインとして採用。Bicep/SQLは宣言資材。
- 企業値は adapter / parameter / tenant policy へ隔離し、mock・合成データでMVPを完成可能にする。
- knowledge maintenance を標準面とし、AIによる分類・ドリフト検出・タクソノミ変更案・再ベクター化を許可。
- taxonomy / prompt / embedding model / chunker / source を版管理し、新generationを検証後に切替、旧世代へロールバック可能にする。

### 第5回追記（Takasaki · NPC）

> Takasaki: 顧客より上に同社のエンジニア以外の方が想定利用者にいるかもしれません。顧客に向けてはセキュリティの観点から他に比べて優先度が低いかもしれません。  
> NPC: 「顧客」は当初「会社のエンジニア（最初は Alterbooth）」と読んで齟齬があった。確認し直し、利用者表の一番下（Backlog 起票者）の優先度を下げる。  
> NPC: 一連フローを非同期化し、フロー自体の堅牢性を担保すべき。  
> NPC: AI による思考・更新・保守にも影響する場面ではスレッドセーフな実装が必要不可欠。

- Backlog 起票者は間接受益・優先度低。社内非エンジニア利害関係者は要確認枠として追加。
- 非同期ジョブ分離と共有状態の競合耐性を目的・制約・認識・Assumption に反映。

### 課題説明資料メモ（nec-phase4.pptx）

- §11: GitHub / Teams / 別Backlog / 公式情報（メール打ち消し）
- §12: As-Is スイムレーン
- §13: 課題3点
- §14: To-Be · 標語
- §15: Azure · Zoom
