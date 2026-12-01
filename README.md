# recall-engine

一問一答の単語帳型の訓練エンジン。カードの出題と自己評価による想起の記録、間隔反復、学習曲線に沿った出題、モチベーションの維持をまとめて受け持つ。学習対象は教材（デッキ）として差し替えられる。

| 場所 | 内容 |
| --- | --- |
| [`spec/`](spec/README.md) | エンジンのドメイン仕様（学習対象・端末・実装に依存しない） |
| [`decks/`](decks/) | 教材。最初の教材は [`cognitive-exploration`](decks/cognitive-exploration/README.md)（認知・ドロワーの双方向カード。Cognitive Exploration Lab の ID を参照する） |
| [`primary/`](primary/) | 一次資料（仕様の判断の出典） |
