# Requirements（要求・要件）

**P1–P2** の正本。設計詳細は `docs/design/`、実装計画は `.agents/plans/`。

## フォルダ規則

1 要求トピック = 1 フォルダ（スラッグ名・わかりやすい英数字）。

```
docs/requirements/
├── README.md
├── _template/
│   ├── 要求.md
│   └── 要件.md
└── <slug>/          # 例: user-auth, inventory-core
    ├── 要求.md      # P1 要求定義
    └── 要件.md      # P2 要件定義（要求.md へリンク）
```

## 工程

| ファイル | 工程 | ゲート |
|----------|------|--------|
| `要求.md` | P1 | H0 プロダクト概要が存在 |
| `要件.md` | P2 | 要求.md がレビュー可能；検証可能な条件 |

## 現在の成果物

| Scope | P1 要求 | P2 要件 / 判定 | 状態 |
|---|---|---|---|
| Product MVP | [`product-mvp/要求.md`](product-mvp/要求.md) | [`product-mvp/到達チェックリスト.md`](product-mvp/到達チェックリスト.md) | 要求 agreed · **L-Product 到達**（G1–G3） |
| inquiry-intake | [`inquiry-intake/要求.md`](inquiry-intake/要求.md) | [`inquiry-intake/要件.md`](inquiry-intake/要件.md) | agreed |

## 推敲

`>` 行はユーザー・PM の思考メモ。エージェントは草案後、ユーザー入力を `>` に反映してから本文へ昇格。

## スキル

- 読取: `design-reference`, `lifecycle-reference`
- 記録: `design-record`（requirements パスも可）

詳細: [PROJECT_LIFECYCLE.md](../PROJECT_LIFECYCLE.md)

## 例

| 種類 | パス |
|------|------|
| 空テンプレ | `_template/要求.md`, `要件.md` |
| 記入済み | [`product-mvp/`](product-mvp/) · [`inquiry-intake/`](inquiry-intake/) |

キット中立サンプル（必要なときだけ）: [`.agents/docs/_example/`](../../.agents/docs/_example/)  
現状マップ: [`../STATUS.md`](../STATUS.md)
