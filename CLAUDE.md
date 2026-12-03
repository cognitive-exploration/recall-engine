# CLAUDE.md

- 社内の決まり事は handbook（`cognitive-exploration/handbook`、手元では `~/projects/cognitive-exploration/handbook`）に従う。要点：人間の社員を「so03」または「so」と呼ぶ（「ユーザー」とは呼ばない。既存の文書の「ユーザー」は so03 を指すものとして読む）。役割と、so03 の了承が要る事柄は handbook の `roles.md`。

本プロジェクトの正式な仕様は [`spec/`](spec/README.md) にある。作業前に `spec/README.md` の規約（ID 体系・合意レベル・出典表記・改訂ルール）を読むこと。

- エンジンの仕様（`spec/`）は、学習対象（会話・資格・語学など）・端末・実行環境・AI モデル・保存方式に依存しない。教材に固有の語や ID を `spec/` の規則に持ち込まない（INV-03）。
- 仕様を変更したら `spec/09-decision-log.md` に DEC を追記する。〔U〕（ユーザー合意）の事項は、ユーザーの判断なしに変更しない。
- 仕様が沈黙している事項は `primary/` に立ち返り、必要なら `spec/10-open-issues.md` に起票する。
- 実装上の判断は `spec/` に書かない。
- 形式仕様（TLA+）は `spec/formal/`。状態機械・不変条件・出題規則を変えたら、対応するモデルを更新して `sh spec/formal/check.sh` を通す（DEC-009）。
- 先に成果物を作り、試して改善する方針である。〔H〕の値は試用の記録を見て調整してよい（DEC を書く）。
- 教材は `decks/<教材 ID>/` に置き、`spec/08-decks.md` の形に従う。教材の中身（ノート）の追加・修正に DEC は要らない。版を上げ、教材の README の変更の記録に書く。
- `decks/cognitive-exploration/` は Cognitive Exploration Lab（`~/projects/cognitive-exploration/lab`、以下 lab）の ID を参照する。lab のカタログ（名称・説明・例）を写さない。lab は読むだけで、書き込まない。lab 側に変更が要るときは案として示し、ユーザーの合意を得てから lab の DEC で扱う。
- 会話例は「正解」ではなく「一例」、分解は「代表的な分解」として扱う（BR-MD-05・BR-MD-06）。lab のドロワーには例文を載せない。例文は教材の側に置く。

## 開発の流れ（エージェントが作り、so03 が試作版を触って使用感を伝える）

- 変更はブランチを切って PR にする。`main` に直接 push しない。
- so03（実践者）は試作版を触って使用感を伝えるだけで、設計や採否の判断はしない。採否とマージはエージェント（統括）が、テスト・画面テストと so03 の使用感をもとに決める（handbook の `roles.md`）。so03 に聞くのは「使ってみてどうか」だけにする。
- PR を出すと、試作版 `https://cognitive-exploration.github.io/recall-engine/preview/pr-<番号>/` ができ、URL・画面テストの結果・画面が PR にコメントされる（`.github/workflows/pages.yml`）。
- PR を出す前に `app/` で `npm test` と `npm run e2e`（Playwright。スマホの画面サイズで起動・回答・記録・オフラインを確かめる）を通す。画面を変えたら、`app/e2e/` の手順か撮る画面を足す。
- PR の説明は `.github/pull_request_template.md` の形で書く。特に「朝に試す手順」は 3 つまで、スマホで 5 分以内に終わるものにし、so03 に判断を求める書き方をしない。
- 試作版は保存先を本番と分けている（`app/src/channel.ts`・`app/public/sw.js`）。この分離を崩す変更をしない。

## 言語・ツール

- 文書・コミットメッセージは日本語。
- Python を使う場合は pip ではなく uv。
