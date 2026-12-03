# 実装文書：最初の版（PWA）

本書は実装上の判断を記す。仕様（[`spec/`](../../spec/README.md)）は本書を参照しない。仕様と本書が食い違ったら仕様を正とし、実装を直す。

| 項目 | 値 |
| --- | --- |
| アプリの版 | 0.1.0 |
| 出題規則の版 | `sched-0.1.0`（[`app/src/engine/params.ts`](../../app/src/engine/params.ts)） |
| 対応する仕様の版 | 0.1.0（DEC-001〜009） |
| 作成日 | 2026-12-01 |

## 1. 技術と端末の選定

2026-12-01 にユーザーが選んだ（推薦案をそのまま採用）。

| 項目 | 選んだもの | 理由 |
| --- | --- | --- |
| 形 | **PWA**（TypeScript の静的 Web アプリ。Vite でビルド） | スマホで毎日使え、Mac のブラウザでも試せる。試して直す速さを優先した |
| 端末への届け方 | **GitHub Pages**（[`.github/workflows/pages.yml`](../../.github/workflows/pages.yml)）。PR ごとに試作版も載せる（§2.1） | スマホでそのページを開き「ホーム画面に追加」する。試作版は夜に作ったものを朝に触って確かめるため |
| 保存 | 端末のブラウザの中（IndexedDB）。オフラインでも動く（service worker） | サーバーを持たない |
| 記録の退避 | 設定画面から **JSON で書き出し・読み込み**。同期はしない | ブラウザのデータを消すと記録も消えるため |
| 教材のファイル | **`notes.md` のまま**を正本とし、ビルド時に JSON へ変換する | 人が書きやすい。教材の形を変えずに済む |

画面の枠組み（React など）は使わず、素の TypeScript で書いた。依存は Vite・Vitest・TypeScript だけである。

## 2. 動かし方

Node.js 20 以上が要る。`app/` で作業する。

```bash
cd app && npm install
```

```bash
npm run dev
```

`http://localhost:5179` などで開く（`--host` 付きなので、同じ Wi-Fi のスマホからも Mac の IP アドレスで開ける。ただし service worker は https か localhost でしか動かないので、オフライン動作は確かめられない）。

```bash
npm test
```

```bash
npm run build
```

`dist/` に静的ファイルができる。`npm run preview` で確かめられる。

### 2.1 GitHub Pages に載せる（本番と試作版）

[`pages.yml`](../../.github/workflows/pages.yml) が、テスト・ビルドして `gh-pages` ブランチに置く。Pages の配信元は「Deploy from a branch：`gh-pages` / `(root)`」にする（Settings → Pages → Source）。

| 契機 | 置き場所 | URL |
| --- | --- | --- |
| `main` への push | ルート（本番） | https://cognitive-exploration.github.io/recall-engine/ |
| PR を開く・push する | `preview/pr-<番号>/`（試作版） | https://cognitive-exploration.github.io/recall-engine/preview/pr-<番号>/ |
| PR を閉じる（マージを含む） | 試作版を消す | — |

- 試作版の URL は、PR を開いたときにワークフローが PR にコメントする。push のたびに上書きされ、反映まで 1〜2 分かかる。
- 置き換えは [`publish-pages.sh`](../../.github/scripts/publish-pages.sh) が行う。本番を載せるときは `preview/` を残す。同時に走った実行と push がぶつかったら、取り直してやり直す。
- フォークからの PR は書き込み権限がないので載せない。
- スマホでは、公開された URL を Safari／Chrome で開き、「ホーム画面に追加」する。試作版も同じように追加できる（名前は「recall PR #12」のようになる）。

**試作版と本番の分離**：試作版は本番と同じオリジンに置くので、そのままでは本番の記録とキャッシュを読み書きしてしまう。そこでビルド時の系統（`VITE_CHANNEL`。本番は空、試作版は `pr-12` など）で次のように分ける（[`app/src/channel.ts`](../../app/src/channel.ts)・[`app/public/sw.js`](../../app/public/sw.js)）。

| 項目 | 本番 | 試作版（例：pr-12） |
| --- | --- | --- |
| IndexedDB の名前 | `recall-engine`（従来のまま） | `recall-engine-preview-pr-12` |
| service worker | `./sw.js`（従来のまま） | `./sw.js?channel=pr-12`（スコープは `preview/pr-12/`） |
| キャッシュ名 | `recall-v1` | `recall-preview-pr-12-v1` |
| 表示 | なし | 画面上部の帯「試作 PR #12（コミット）・記録は本番と別」、タブとホーム画面の名前 |

- 本番の service worker は `preview/` 以下のリクエストを扱わない。各 service worker は自分の系統のキャッシュだけを消す。
- PR を閉じても、端末に残った試作版の記録（IndexedDB）は消えない。気になるときはブラウザのサイトデータを消す（本番の記録も消えるので、先に設定画面から書き出す）。
- 手元で試作版を作るとき：`VITE_CHANNEL=pr-12 VITE_COMMIT=$(git rev-parse HEAD) npm run build`。

**画面テスト**（[`app/e2e/`](../../app/e2e/)・Playwright）：ビルド済みの `dist/` を `vite preview` で配信し、スマホの画面サイズ（Android＝Chromium の Pixel 7、iPhone＝WebKit の iPhone 15）で、起動・今日の分を解き終える・再読み込みで記録が残る・一度開いたらオフラインでも開ける、を確かめる。手元では `npm run e2e`（ビルドから行う。初回は `npx playwright install chromium webkit`）。オフラインの試験では、service worker が応答したこと（`navigator.serviceWorker.controller`）も確かめる。

- ワークフローは PR でも本番でも画面テストを走らせる。PR では失敗しても試作版は載せ、PR のコメントに結果を書いてジョブを失敗にする。本番は通ったときだけ載せる。
- 撮った画面は試作版の `_check/` に置き、PR のコメントに並べる（[`preview-comment.sh`](../../.github/scripts/preview-comment.sh)）。コメントは 1 つだけで、push のたびに書き換える。
- 画面テストの画面は Android の分だけ撮って PR に並べる。

非公開リポジトリで Pages を使うには、GitHub の有料プランが要る。公開リポジトリなので、教材（lab の ID と名称を含む参照の表）も公開される点に注意する。記録は端末の中だけにあり、公開されない。

### 2.2 教材を直したとき

- ノートを直したら、`decks/<教材 ID>/notes.md` を書き換え、教材の版を上げる（`deck.json` の `version` と README の変更の記録）。アプリは `npm run dev`・`npm run build` の前に教材を読み直す（`app/scripts/build-decks.mjs`）。
- 参照の ID が参照の表にないと、ビルドが止まる（BR-DK-04）。
- lab の参照先の版を上げるときは、`deck.json` の `references.commit` を書き換えてから、参照の表を作り直す。lab には書き込まない（`git show <コミット>:<パス>` で読むだけ）。

```bash
node decks/cognitive-exploration/tools/gen-lab-refs.mjs
```

## 3. 構成

| 場所 | 内容 |
| --- | --- |
| `app/src/engine/` | エンジン。画面に依存しない純粋な関数。教材の中身の意味を解釈しない（INV-03） |
| `app/src/engine/scheduler.ts` | SM-01 と 06 §2.1。原記録の再生（INV-02） |
| `app/src/engine/daily.ts` | 今日の分の組み立て（06 §1・§3・§4） |
| `app/src/engine/session.ts` | セッションの中の並び（BR-SC-05・08・09・12、再出題） |
| `app/src/engine/motivation.ts` | 継続日数・節目・地図・進捗（07） |
| `app/src/store/db.ts` | IndexedDB。記録は追記だけ（INV-01） |
| `app/src/channel.ts` | 配信の系統（本番／試作版）。保存先と service worker の分け方（§2.1） |
| `app/src/ui/` | 画面 |
| `app/scripts/build-decks.mjs` | 教材 → `app/src/generated/decks.json`（生成物。コミットしない） |
| `app/test/formal.test.ts` | 形式仕様 `CardReview.tla` との照合 |
| `app/test/engine.test.ts` | 出題・セッション・モチベーション・教材の規則 |
| `app/test/channel.test.ts` | 本番と試作版の保存先の分離 |
| `app/e2e/flow.spec.ts` | 画面テスト（スマホの画面サイズで毎日の流れを通す） |
| `decks/<教材 ID>/deck.json` | 教材の機械可読のマニフェスト（[deck-format.md](deck-format.md)） |

## 4. 仕様との対応

| 仕様 | 実装 | テスト |
| --- | --- | --- |
| BR-MD-04・08：裏を開く前は評価できない／1 枚 2 操作 | 表の画面には裏の内容も評価ボタンも置かない。「答えを見る」→ 3 値のボタン一押し。キーボードは Space／1・2・3 | 画面で確認 |
| BR-MD-05・06：一例・代表例の表示 | 裏の見出し（`backHeading`）と「正解ではありません」の注記。評価の手引きを裏に畳んで置く | `engine.test.ts` 教材 |
| BR-MD-07：メモは任意 | 裏の「メモ（任意）」を開いたときだけ入力欄が出る。促さない | — |
| BR-MD-09・INV-02：遊びの記録は状態を変えない | `effect()` が `mode: 'play'` を無視する | `formal.test.ts` |
| INV-01：追記だけ | 保存は `add` のみ。取り消しは取消記録（`type: 'undo'`）を追記する | `formal.test.ts`（AppendOnly） |
| INV-02：原記録から求める | 起動時に `replay()`。評価ごとの更新は同じ `effect()` を一件当てる | `formal.test.ts`（Inv_02） |
| INV-07・BR-MO-01：励ましは評価の値に依存しない | 継続日数・節目・地図は、通常の記録の日付・件数・導入（出題時の状態が新規）だけを読む | `formal.test.ts`（Inv_07） |
| INV-09：版を残す | 想起記録に `deckVersion`・`schedulerVersion` | — |
| SM-01・06 §2.1 | `applyReview()`・`resumeState()` | 遷移表を TLA+ の写しと総当たりで照合 |
| SM-02 | セッションの開始・終了を操作記録に残す。30 分操作がなければ中断。評価されなかった出題は記録しない | — |
| BR-SC-03 揺らぎ | 3 日以上の間隔に ±5%。カード ID と評価時刻のハッシュで決める | `formal.test.ts` |
| BR-SC-05・06 | 学習中・再学習 → 期日切れ → 今日が期日 → 新規。復習は `E ÷ I` の大きい順 | `engine.test.ts` |
| BR-SC-07 | `SiblingGuard`。今日すでに評価したカードと、今日の分に入れたカードのノートを数える | 両方 |
| BR-SC-08・09 | `SessionQueue.next()` | `engine.test.ts` |
| BR-SC-10・11 | `buildDailyPlan()` の新規の選び方 | 両方 |
| BR-SC-12 | 難所（未想起 8 回）は同じセッションで 2 回まで再出題。ホームと出題中に保留を提案 | `engine.test.ts` |
| BR-SC-13 | 復帰中は今日の分を 1 日の目安まで。ホームに見込み日数（BR-MO-07） | `engine.test.ts` |
| BR-SC-15 | 今日の分のあとに「先取りで N 枚」（期日の近い順、最大 10 枚） | `engine.test.ts` |
| BR-MO-02・04・05・08 | ホームに枚数と所要時間。完了の表示。途中で終えても「ここまでの記録」 | 画面で確認 |
| BR-MO-06 | 設定：新規の上限・1 日の目安・学習日の境目・教材ごとの一時停止 | — |
| BR-MO-12 地図 | 認知操作（行）× 様相（列）の升目。導入したカードのある升目を塗る | `engine.test.ts` |
| BR-MO-13 遊び | 導入済みから 10 枚・60 秒。結果は枚数と秒数だけ | 画面で確認 |
| BR-MO-14・15 | 節目のお知らせ。新しいカードに NEW の印 | — |
| BR-DK-03・04・07 | 参照の表を生成。未知の参照でビルドを止める。教材から消えたカードは起動時に退役の操作記録を追記 | `engine.test.ts` |

### 4.1 形式仕様との照合（`app/test/formal.test.ts`）

`spec/formal/tla/CardReview.tla` の `Apply`・`Resume` を TypeScript にそのまま写し、実装と照合する。

1. **遷移表**：状態 × 評価 × 間隔 × 経過日数 × 再学習前の間隔の組（5,000 通り以上）で、実装の次の状態が形式モデルと一致する。形式モデルは倍率を切り捨てで表し揺らぎを持たないので、比べるときだけ実装もその設定にする（OI-014）。
2. **不変条件**：`MC_CardReview` と同じ教材（a1・a2 は兄弟、b1 は a1 のノートを前提とする。新規の上限 2、4 学習日、記録 8 件まで）で、実装の「今日の分」を出題の条件として 1,500 通りを乱択で辿り、各手順で TLA+ の不変条件（Inv_02・MD09・06・SC04・SC07・SC10 の 2 つ・SC11・07、AppendOnly・RetiredStays）を確かめる。主な状態と導入の分岐に届いていることも確かめる。
3. **空振りでないこと**：兄弟の分離を外す（NoSiblingRule）、兄弟の導入順を外す（NoOrderRule）と、それぞれの不変条件の違反を実際に検出する。初版の再開の規則（ResumeLiteral）では間隔のないカードが復習待ちに入ることも確かめる。

TLC の全状態探索ではなく乱択なので、網羅の保証は形式モデルの側（`sh spec/formal/check.sh`）にある。

## 5. 実装上の判断（仕様が値や方法を定めていないもの）

| 事項 | 判断 | 理由・備考 |
| --- | --- | --- |
| 間隔の丸め | 四捨五入 | 仕様の「丸める」を一般的な意味に取った。形式モデルは切り捨て。OI-014 に起票 |
| 学習日の境目の初期値 | 午前 4 時 | 深夜の学習を前日に数える。設定で変えられる |
| 学習日の記録 | 想起記録・操作記録に、記録したときの学習日（`day`）を持たせる | 境目の設定を変えても、過去の記録から求める状態が変わらない（INV-02） |
| 記録の並び | 時刻の順（同時刻は追記の順）で再生する | 書き出した記録を別の端末で読み込んでも、同じ順になる |
| 復帰中の判定 | 前回の判定結果を端末に覚えておく（`meta.catchUp`） | 「目安以下になったら終える」には前回の状態が要る。カードの状態ではないので INV-02 の対象外 |
| 今後 7 日の負荷 | 今日から 6 日後までに期日が来る復習待ちの枚数（期日切れを含む）÷ 7 | |
| 定着率 | 直近 14 学習日の、出題時の状態が「復習中」の通常の記録のうち、未想起でない割合。記録がなければ判定しない | |
| 所要時間の見込み | 直近の通常の記録の、表を見せてから評価までの時間の中央値（5 件未満なら 20 秒）。新規は 1.5 枚分 | |
| 先取りの枚数 | 一度に最大 10 枚 | |
| 取り消し | 出題中に、直前の評価を一つだけ取り消せる。取消記録を追記し、そのカードを出し直す | 押し間違いのため（03 §4） |
| 保留 | 裏の画面の「このカードを保留する」。再開は設定画面から | |
| 受講の開始 | 起動時に、受講の記録のない教材の受講を追記する | |
| 退役 | 起動時に、記録はあるが教材から消えたカードの退役を追記する | BR-DK-07 |
| 遊びのラウンドの評価 | 通常と同じ 3 値で記録する（種別 `遊び`） | 03 §4 の自己評価は必須項目のため。結果には使わない |
| 表示の言葉 | 3 値のボタンは「すぐ出た／時間がかかった／出なかった」とし、仕様の語（即時想起など）を小さく添える | 一目で選べるように |
| 補足のフィールド | どのカードにも出さない | 教材の README のカード型の定義に従った |

## 6. まだできていないこと

- 通知（BR-MO-10）。iOS の PWA の通知は制約が多いので、使ってみてから決める。
- 上限を上げる提案（BR-SC-11）は文面だけで、ワンタップで上げる操作はない。
- 同期。端末をまたぐときは書き出し・読み込みで移す。
- 学習中の段階（OI-001）・応答時間の利用（OI-006）は、仕様どおり持たない。
- service worker によるオフライン動作は、画面テスト（Chromium・WebKit）と、iOS シミュレータ（iPhone 18 Pro・iOS 27.2）で確かめた（2026-12-03、#3）。Safari で開いた場合も、ホーム画面に追加したアプリを完全に終了してから開き直した場合も、配信を止めた状態で画面が出て、記録も残っていた。端末が空き容量不足で保存を消す場合は確かめていない。
- **iPhone では、Safari で開いたときとホーム画面のアプリで、記録が別々に保存される**（iOS の仕様。シミュレータで確かめた）。Safari で付けた記録はホーム画面のアプリには出てこない。ふだんはホーム画面のアプリだけを使い、移すときは設定画面の書き出し・読み込みを使う。
