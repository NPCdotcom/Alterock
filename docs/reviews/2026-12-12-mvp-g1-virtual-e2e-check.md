---
title: Check — MVP G1 virtual E2E (SIKUTTAR-3)
kind: review
status: recorded
verdict: pass
plan: docs/requirements/product-mvp/到達チェックリスト.md
reviewed_at: "2026-12-12"
role: reviewer
---

# Check — MVP G1 virtual E2E

## Verdict

**pass**（mock コネクタのまま仮想実践 1 本。同一 `inquiryId` で G1.1–G1.8 を観測）

## Runbook memo

| Field | Value |
|-------|-------|
| Date | 2026-12-12 |
| SWA | `https://brave-pond-074176f00.3.azurestaticapps.net` |
| Tenant | `debug` |
| Product | `sikuttar` |
| Issue key | `SIKUTTAR-3` |
| Inquiry ID | `1defd6a7-8053-48ab-b962-1d5f0b4385b8` |
| Correlation (intake) | `c5e6fba1-6326-4b04-a166-2bf5181063d0` |
| Draft ID | `31f5d854-d689-471c-8b74-fe84669d0f7a` |
| Actors | confirm/draft=`user:g1-agent` · approve/reflect=`user:g1-approver` |

## Gate table

| # | Result | Evidence |
|---|--------|----------|
| G1.1 | pass | `intake_events` `source_event_key=nid:debug:fd8994c3-…` · `state=processed` · receipt `2eb82818-…`（Webhook 受理の永続） |
| G1.2 | pass | ops `/api/operations/inquiries?productId=sikuttar` に 1 行 · fetch→inquiry 作成済み |
| G1.3 | pass | job `2d17a5ef-…` `ensure-github-link` **succeeded** · `external_links` → `https://github.com/NPCdotcom/Sikuttar/issues/1`（mock） |
| G1.4 | pass | classify → `proposed` → POST confirm → `labelConfirmationStatus=confirmed` · actor `user:g1-agent` |
| G1.5 | pass | GET `/api/inquiries/{id}/knowledge/search?homeId=sikuttar` · criteria `labelKeys=["topic.general"]`（hits=0 でも根拠条件は提示） |
| G1.6 | pass | generate → submit → approve · draft `approved` · audit `draft.approved` |
| G1.7 | pass | POST reflect → `status=reflected` · reflection `9d059057-…`（Backlog mock） |
| G1.8 | pass | GET audit · actions `labels.confirmed` · `draft.approved` · `reflection.succeeded`（同一 inquiry） |

## Fixes this turn (blocker)

classify キューが poison 落ちしていた。原因は Storage Queue が **JSON 文字列**で届くのに `classifyQueue` が `parseQueueMessage` 未適用だったこと。`apps/worker/src/index.ts` で他キューと同様に parse して再デプロイ → poison 再投入 → `classificationStatus=classified`。

## Notes

- Backlog/GitHub は mock（title `[mock] …`）。G3 は未実施。
- 検索 hits は 0（知識シード薄）だが G1.5 の「条件・引用が確認可」は criteria で満たす。
- 生ログ: `.deploy/g1-e2e-evidence.json`（gitignore · 非コミット）

## Remaining

1. G2 SWA 認証 + `agent` / `approver`
2. 任意 G3 実コネクタ
