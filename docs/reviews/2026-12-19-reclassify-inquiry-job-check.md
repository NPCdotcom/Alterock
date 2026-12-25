---
title: Check — reclassify inquiry job and trigger
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/reclassify-inquiry-job.md
reviewed_at: "2026-12-19"
role: reviewer
---

# Check — reclassify inquiry job and trigger

## Verdict

**pass** — `reclassifyInquiry` ドメイン実行、worker queue（`alterock-reclassify`）、HTTP（`POST /api/inquiries/{inquiryId}/reclassify`）を実装し、ローカル試験と API/Worker zip-deploy 後のライブ health を確認。

## Evidence

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 143 pass |
| `pnpm --filter @alterock/api test` | 45 pass |
| `pnpm --filter @alterock/worker test` | 12 pass |
| typecheck domain / persistence / api / worker | pass |

## Criterion ↔ factor

| AC | Factors | Result |
|----|---------|--------|
| AC1 | `reclassifyInquiry` + `applyInquiryClassification(force: true)` | pass — 確定済み問い合わせも最新ヒントで再分類し `proposed` へ戻す |
| AC2 | `applyInquiryClassification`（通常経路） | pass — `force` 未指定は従来どおり `already_classified` |
| AC3 | `handleReclassifyQueueMessage`（`alterock-reclassify`） | pass — `ReclassifyInquiryQueue.v1` を処理 |
| AC4 | `POST /api/inquiries/{inquiryId}/reclassify` | pass — 200 reclassified / 404 not_found |

## Live deploy

- `pnpm package:functions` → `func-alterock-api-dev` · `func-alterock-worker2-dev` 双方へ zip-deploy
- SWA `/api/health` 200 · Function `/api/health` 200

## Remaining

- 保守 UI（taxonomy / 文書 / 世代 / 再分類トリガー）未着手
- リポジトリ未 commit（ユーザー未依頼）
