// SM-01 カードの復習状態と、06 §2.1 間隔の計算。
// 状態は原記録を最初から再生して求める（INV-02）。種別「遊び」の記録は状態を変えない（BR-MD-09）。
// 対応する形式モデル：spec/formal/tla/CardReview.tla の Apply・Resume・Effect・Replay。

import { SCHEDULER, type SchedulerParams } from './params';
import type { CardState, LogEntry, Rating, ShownState } from './types';

export const INITIAL_STATE: CardState = Object.freeze({
  st: 'new',
  ivl: 0,
  due: 0,
  last: 0,
  lapseIvl: 0,
  fails: 0,
  seen: false,
  introDay: 0,
  gradDay: 0,
}) as CardState;

export interface ApplyOptions {
  params?: SchedulerParams;
  /** 揺らぎ（BR-SC-03）の種。カード ID と評価時刻から決める */
  fuzzSeed?: string;
  /** 揺らぎを付けない（形式モデルとの照合用） */
  noFuzz?: boolean;
  /** 端数の丸め方（既定は四捨五入。形式モデルは切り捨て） */
  round?: (x: number) => number;
}

/** 文字列から [-1, 1) の決定的な値を作る（FNV-1a） */
export function hashUnit(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) / 0x1_0000_0000) * 2 - 1;
}

function finishInterval(raw: number, o: ApplyOptions): number {
  const p = o.params ?? SCHEDULER;
  const round = o.round ?? Math.round;
  let ivl = Math.max(1, round(raw));
  if (!o.noFuzz && ivl >= p.fuzzMinInterval && o.fuzzSeed) {
    ivl = Math.max(1, Math.round(ivl * (1 + p.fuzzRatio * hashUnit(o.fuzzSeed))));
  }
  return Math.min(p.maxInterval, ivl);
}

function graduate(s: CardState, day: number, ivl: number): CardState {
  return { ...s, st: 'review', ivl, due: day + ivl, last: day, gradDay: s.gradDay === 0 ? day : s.gradDay };
}

export function shownStateOf(s: CardState): ShownState {
  switch (s.st) {
    case 'new':
      return 'new';
    case 'learning':
      return 'learning';
    case 'review':
      return 'reviewing';
    case 'relearn':
      return 'relearn';
    default:
      throw new Error(`出題できない状態です: ${s.st}`);
  }
}

/** 通常の出題の結果（06 §2.1）。TLA+ の Apply に対応する */
export function applyReview(s: CardState, rating: Rating, day: number, o: ApplyOptions = {}): CardState {
  const p = o.params ?? SCHEDULER;
  const round = o.round ?? Math.round;
  let s0 = s;
  if (s0.st === 'new') s0 = { ...s0, st: 'learning', seen: true, introDay: day };
  const fails = rating === 'fail' ? s0.fails + 1 : s0.fails;

  switch (s0.st) {
    case 'learning':
      if (rating === 'fail') return { ...s0, last: day, fails };
      return graduate(s0, day, 1);
    case 'review': {
      if (rating === 'fail') return { ...s0, st: 'relearn', lapseIvl: s0.ivl, last: day, fails };
      const elapsed = day - s0.last;
      const early = day < s0.due; // BR-SC-15：期日前は B = E
      if (rating === 'quick') {
        const b = early ? elapsed : Math.max(s0.ivl, elapsed);
        return graduate(s0, day, finishInterval(Math.max(b + 1, round(b * p.quickMul)), o));
      }
      const b = early ? elapsed : s0.ivl;
      return graduate(s0, day, finishInterval(Math.max(b + 1, round(b * p.slowMul)), o));
    }
    case 'relearn':
      if (rating === 'fail') return { ...s0, last: day, fails };
      return graduate(s0, day, finishInterval(Math.max(1, round(s0.lapseIvl * p.lapseMul)), o));
    default:
      throw new Error(`出題できない状態です: ${s0.st}`);
  }
}

/** 保留からの再開（SM-01、DEC-009）。TLA+ の Resume に対応する */
export function resumeState(s: CardState, day: number): CardState {
  if (!s.seen) return { ...s, st: 'new' };
  if (s.gradDay > 0) return { ...s, st: 'review', due: day };
  return { ...s, st: 'learning' };
}

export function isStopped(s: CardState): boolean {
  return s.st === 'suspended' || s.st === 'retired';
}

export function cardKey(deckId: string, cardId: string): string {
  return `${deckId}/${cardId}`;
}

/** 取消記録で打ち消された記録を除き、記録順に並べる */
export function effectiveLogs(logs: readonly LogEntry[]): LogEntry[] {
  const undone = new Set<string>();
  for (const e of logs) if (e.type === 'undo') undone.add(e.target);
  return logs.filter((e) => e.type !== 'undo' && !undone.has(e.id));
}

/** 1 件の記録がカードの状態に与える効果。TLA+ の Effect に対応する */
export function effect(s: CardState, e: LogEntry, o: ApplyOptions = {}): CardState {
  switch (e.type) {
    case 'review':
      if (e.mode === 'play') return s; // BR-MD-09
      if (isStopped(s)) return s; // INV-06：出題できない状態の記録は効果を持たない
      return applyReview(s, e.rating, e.day, { ...o, fuzzSeed: `${e.cardId}@${e.ratedAt}` });
    case 'suspend':
      return isStopped(s) ? s : { ...s, st: 'suspended' };
    case 'resume':
      return s.st === 'suspended' ? resumeState(s, e.day) : s;
    case 'retire':
      return { ...s, st: 'retired' };
    default:
      return s;
  }
}

/** 原記録を最初から再生して、カードごとの状態を求める（INV-02）。TLA+ の Replay に対応する */
export function replay(logs: readonly LogEntry[], o: ApplyOptions = {}): Map<string, CardState> {
  const states = new Map<string, CardState>();
  for (const e of effectiveLogs(logs)) {
    if (e.type !== 'review' && e.type !== 'suspend' && e.type !== 'resume' && e.type !== 'retire') continue;
    const key = cardKey(e.deckId, e.cardId);
    states.set(key, effect(states.get(key) ?? INITIAL_STATE, e, o));
  }
  return states;
}

export function stateOf(states: Map<string, CardState>, key: string): CardState {
  return states.get(key) ?? INITIAL_STATE;
}
