# 教材の機械可読の形（`deck.json`・`recall-deck/1`）

[08-decks](../../spec/08-decks.md) §1 の「ノートのファイル形式は実装文書で決める」を受けた、最初の実装の形である。教材の README が正本で、`deck.json` はそれを機械で読める形にしたもの。食い違ったら README を正とし、`deck.json` を直す。

## 1. `deck.json`

| キー | 内容 | 仕様 |
| --- | --- | --- |
| `format` | `"recall-deck/1"` | |
| `id`・`version`・`name`・`description`・`language` | マニフェスト | 08 §1・§2、BR-DK-05 |
| `references` | 参照先：`system`・`label`・`specVersion`・`commit`（固定するコミット）・`table`（参照の表のパス） | BR-DK-02・03 |
| `notes` | `{ "file": "notes.md", "format": "md-note-tables" }` | |
| `fields[]` | `name`・`type`（`text`・`ref`・`list`）・`system`（参照の表の系）・`required` | 03 §2.4 |
| `cardTypes[]` | `id`・`name`・`front`・`back`・`backAux`（裏に補助として添えるフィールド）・`answerKind`（`正解`・`一例`・`代表例`）・`backHeading`・`requires`（作る条件）・`prompt`（表に添える問い。任意）・`guide`（`quick`・`slow`・`fail`・`note`） | 03 §2.3、BR-MD-05・06 |
| | **並び順が兄弟の導入順**（先のカード型から導入する） | BR-SC-10 |
| `groupSystems[]` | 系統：`name`・`field`（どのフィールドの参照から決めるか）・`pattern`（参照 ID の先頭を大分類に丸める正規表現） | 03 §2.5 |
| `primarySystem` | 主系統（交互練習） | BR-SC-08 |
| `map` | 地図の軸：`{ "x": 系統, "y": 系統 }` | BR-MO-12 |

## 2. ノート（`md-note-tables`）

```markdown
### <ノート ID>

| フィールド | 値 |
| --- | --- |
| <フィールド名> | <値> |
```

- 見出し `###` の並び順が導入順になる。
- 参照・リストは、値の中のバッククォート `` `ID` `` をすべて取り出す。
- テキストの `<br>` は改行になる。
- 前提は、行 `| 前提 | `ノート ID` または `系統:グループ ID` |` で書ける（初版の教材にはない）。

## 3. 参照の表（`generated/lab-refs.json`）

```json
{ "source": { "system": "lab", "specVersion": "...", "commit": "<40 桁>" },
  "systems": { "C": { "C07": { "name": "推論" }, "C07.11": { "name": "..." } },
               "DW": { "DW01.01.04": { "name": "北海道", "text": "<事実の文面>" } } } }
```

- 教材ごとの生成スクリプト（例：`decks/cognitive-exploration/tools/gen-lab-refs.mjs`）が、固定したコミットの正本から作る。手で編集しない（BR-DK-03）。
- ID の階層は `.` で表す。表示では上位の名前をたどる（例：推論 › 類型推論（ラベリング））。
- 写すのは ID・名称・（ドロワーの事実の）文面だけで、カタログの説明・例は写さない。

## 4. 記録の書き出し（`recall-engine-log/1`）

```json
{ "format": "recall-engine-log/1", "exportedAt": "...", "settings": { ... }, "logs": [ ... ] }
```

読み込みは、まだない記録（`id` で判定）だけを追記する。既存の記録は変えない（INV-01）。
