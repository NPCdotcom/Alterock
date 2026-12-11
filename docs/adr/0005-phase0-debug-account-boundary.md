---
title: Phase 0 デバッグは AlterBooth Azure + Sikuttar 運用境界
status: accepted
accepted_at: "2026-12-10"
created: 2026-12-10
updated: 2026-12-10
sources:
  - docs/operations/debug-deploy/phase0-roadmap.md
  - docs/operations/debug-deploy/account-boundaries.md
  - docs/project-state.yaml
---

# ADR-0005: Phase 0 デバッグは AlterBooth Azure + Sikuttar 運用境界

## Context

ローカル MVP 能力鎖のあとに必要なのは「見える・動く・デバッグ運用できる」状態。秘密情報とアカウント権限をエージェントが保持しない前提で、どのクラウド／どの製品で Phase 0 を行うかを固定する必要がある。

## Decision

- Phase 0 の最終デプロイ先は **AlterBooth 側 Azure** を正とする。
- **当面（2026-12-10）**: AlterBooth サブが無いため、個人無料/クレジット サブ **`alterock-dev-personal`** で Phase 0 を開始する（O-1 案 A）。Bicep パラメータ差し替えで後から AlterBooth へ移設する。
- デバッグ対象プロダクト運用は **Sikuttar** を推奨境界とする（GitHub 転送先は O-3 確定）。
- エージェントはライブ Azure / Backlog / GitHub セッションを持たない。秘密は MI / Key Vault、人の確認ゲートを通す。
- 目標は **Azure 上で見える + ライブ webhook 1 件**。
- 識別子の正本: `docs/operations/debug-deploy/azure-dev-personal.md`

## Consequences

### Positive

- アカウント境界が文書化され、誤って個人/他テナントへデプロイしにくい
- 低コスト・まず動く方針と整合

### Negative / trade-offs

- O-2（Backlog space/project）・O-3（GitHub 転送先）の人間確認がブロッカーになる
- エージェントだけでは Bicep 適用や実 webhook 検証を完了できない

## Facts

- Phase 0 roadmap / account-boundaries は 2026-12-10 agreed
- `infra/` Bicep は未実装

## Assumptions

- Sikuttar を GitHub 転送先とする確認が得られる（未確認時は Hold）

## Open questions

- O-2 Backlog spaceKey/projectKey → 確定 `npcdotcom` / `SIKUTTAR`（2026-12-10）
- AlterBooth サブ準備後の移設タイミング
