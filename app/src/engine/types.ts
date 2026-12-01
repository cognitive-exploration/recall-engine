// エンジンの型。教材の中身（フィールドの値の意味）には依存しない（INV-03）。

export type Rating = 'quick' | 'slow' | 'fail'; // 即時想起・遅い想起・未想起（BR-MD-03）
export type AnswerKind = '正解' | '一例' | '代表例'; // 裏の性質（BR-MD-05）

/** SM-01 の状態。「復習中」は出題中の一時的な状態なので、保存される状態には現れない */
export type CardStatus = 'new' | 'learning' | 'review' | 'relearn' | 'suspended' | 'retired';
/** 想起記録の「出題時の状態」 */
export type ShownState = 'new' | 'learning' | 'reviewing' | 'relearn';

// ---- 教材（ビルド時に deck.json・notes から組み立てる） ----

export interface FieldDef {
  name: string;
  type: 'text' | 'ref' | 'list';
  system?: string;
  required?: boolean;
}

export interface CardTypeDef {
  id: string;
  name: string;
  front: string[];
  back: string[];
  backAux: string[];
  answerKind: AnswerKind;
  backHeading: string;
  requires: string[];
  prompt?: string;
  guide: { quick: string; slow: string; fail: string; note?: string };
}

export interface GroupSystemDef {
  name: string;
  field: string;
  pattern: string;
}

export interface RefEntry {
  name: string;
  text?: string;
}

/** フィールドの値。参照は ID のまま持ち、表示のときに解決する */
export type FieldValue = { kind: 'text'; text: string } | { kind: 'ref'; ids: string[] };

export interface Note {
  id: string;
  order: number;
  fields: Record<string, FieldValue>;
  /** 系統名 → グループ ID の並び */
  groups: Record<string, string[]>;
  /** 前提：ノート ID またはグループ ID（`系統:グループ`） */
  prereq: string[];
}

export interface Deck {
  id: string;
  version: string;
  name: string;
  description: string;
  references?: { system: string; label: string; specVersion: string; commit: string };
  fields: FieldDef[];
  cardTypes: CardTypeDef[];
  groupSystems: GroupSystemDef[];
  primarySystem?: string;
  map?: { x: string; y: string };
  /** 系統名 → その系統のグループ（並び順どおり） */
  groupCatalog: Record<string, { id: string; name: string }[]>;
  refs: Record<string, Record<string, RefEntry>>;
  notes: Note[];
}

export interface Card {
  /** エンジン内のキー `<教材 ID>/<カード ID>` */
  key: string;
  deckId: string;
  /** `<ノート ID>:<カード型 ID>`（03 §2.3） */
  cardId: string;
  noteKey: string;
  cardTypeId: string;
  /** 導入順（ノートの導入順 → カード型の順） */
  noteOrder: number;
  typeOrder: number;
  /** 主系統のグループ（交互練習 BR-SC-08） */
  primaryGroups: string[];
}

// ---- 記録（追記だけ。INV-01） ----

interface LogBase {
  id: string;
  /** 記録した時刻（ms） */
  at: number;
}

interface DayStamped {
  /** 記録したときの学習日。状態の再計算は設定（学習日の境目）ではなく、この値を使う */
  day: number;
}

export interface ReviewLog extends LogBase, DayStamped {
  type: 'review';
  mode: 'normal' | 'play'; // 種別（BR-MD-09）
  deckId: string;
  cardId: string;
  sessionId: string;
  deckVersion: string;
  schedulerVersion: string;
  shownAt: number;
  revealedAt: number;
  ratedAt: number;
  rating: Rating;
  shownState: ShownState;
  memo?: string;
}

/** 取消記録：対象の記録をなかったものとして扱う */
export interface UndoLog extends LogBase {
  type: 'undo';
  target: string;
}

/** 操作記録 */
export interface CardOpLog extends LogBase, DayStamped {
  type: 'suspend' | 'resume' | 'retire';
  deckId: string;
  cardId: string;
}

export interface SessionLog extends LogBase {
  type: 'session-start' | 'session-end';
  sessionId: string;
  outcome?: 'completed' | 'ended';
}

export interface EnrollLog extends LogBase {
  type: 'enroll' | 'pause' | 'unpause';
  deckId: string;
}

export type LogEntry = ReviewLog | UndoLog | CardOpLog | SessionLog | EnrollLog;

// ---- 求めた状態（派生値。INV-02） ----

export interface CardState {
  st: CardStatus;
  /** 間隔（日） */
  ivl: number;
  /** 期日（学習日番号） */
  due: number;
  /** 最後に通常の評価をした学習日 */
  last: number;
  /** 再学習に入る前の間隔 */
  lapseIvl: number;
  /** 未想起の累計（難所の判定。BR-SC-12） */
  fails: number;
  seen: boolean;
  /** 導入した学習日（0 は未導入） */
  introDay: number;
  /** 初めて復習待ちになった学習日（0 はまだ） */
  gradDay: number;
}

export interface Settings {
  /** 受講ごとの新規の上限（BR-SC-11、初期値 10） */
  newLimit: Record<string, number>;
  /** 1 日の目安（BR-SC-16、初期値 100） */
  dailyTarget: number;
  /** 学習日の境目（時。初期値 4 時） */
  dayStartHour: number;
}
