---
title: Check — promote approved Q&A to knowledge
kind: review
status: recorded
verdict: pass
plan: .agents/plans/algorithms/promote-approved-qa-to-knowledge.md
reviewed_at: "2026-12-17"
role: reviewer
---

# Check — promote approved Q&A to knowledge

## Verdict

**pass** — 承認済み Q&A を知識文書へ載せ、後続問い合わせの検索根拠に乗せるところまでローカル試験とライブ smoke で確認。

## Evidence

| Command | Result |
|---------|--------|
| `pnpm --filter @alterock/domain test` | 137 pass |
| `pnpm --filter @alterock/api test` | 44 pass |
| typecheck domain / api | pass |

## Criterion ↔ factor

| AC | Factors | Result |
|----|---------|--------|
| AC1 | PromoteApprovedAnswerToKnowledge + IndexKnowledgeDocument | pass — 承認後に確定ラベルと home を持つ backlog 文書 |
| AC2 | natural key upsert | pass — 再昇格は同一 documentId を updated |
| AC3 | review reject | pass — 却下では知識化しない |
| AC4 | SearchDocumentsForInquiry 自己除外 | pass — 自身は除外、後続はヒット |
| AC5 | generateAnswerDraft 根拠 | pass — mock 草案が昇格文書を引用。ライブは検索ヒットと根拠スロットに表示。unified AOAI の引用選択は当該文書を毎回は選ばない |

## Live smoke（SWA · NPCdotcom）

- API zip-deploy 後 `/api/health` 200
- 既存承認草案 SIKUTTAR-3 を `POST /api/answer-drafts/{draftId}/promote-knowledge` で作成 → 再 POST で updated
- SIKUTTAR-3 自身の検索は昇格文書を除外
- SIKUTTAR-4 検索ヒット 4（従来 3 + `SIKUTTAR-3 · [mock] SIKUTTAR-3`）
- レビュー器の根拠スロットに昇格 Q&A が表示

## Remaining

- 推奨 B（分類への過去 Q&A ヒント）と C（reclassify）は未着手
- 保守 UI 未着手
- review API ロールは未変更
- リポジトリ未 commit（ユーザー未依頼）
