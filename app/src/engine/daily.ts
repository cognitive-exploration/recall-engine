// 今日の分の組み立て（06 §1・§3・§4）。
// BR-SC-01（期日の来たカード）、BR-SC-06（期日を過ぎた度合いの順）、BR-SC-07（兄弟の分離）、
// BR-SC-10（導入順・前提・兄弟の導入順）、BR-SC-11（新規の枚数）、BR-SC-13（復帰）、BR-SC-14（複数の教材）。

import type { Catalog } from './deck';
import { groupKeysOf } from './deck';
import { DEFAULT_SETTINGS, SCHEDULER } from './params';
import { cardKey, effectiveLogs, isStopped, stateOf } from './scheduler';
import type { Card, CardState, LogEntry, ReviewLog, Settings } from './types';

export interface PlanOptions {
  /** 形式モデルの検査用：兄弟の分離を外す（CardReview_NoSiblingRule に当たる） */
  enforceSiblings?: boolean;
  /** 形式モデルの検査用：兄弟の導入順を外す（CardReview_NoOrderRule に当たる） */
  enforceOrder?: boolean;
}

export interface PlanInput {
  catalog: Catalog;
  logs: readonly LogEntry[];
  states: Map<string, CardState>;
  today: number;
  settings: Settings;
  /** 前回求めたときに復帰中だったか（BR-SC-13 の終わりの判定に使う） */
  prevCatchUp: boolean;
  options?: PlanOptions;
}

export interface DailyPlan {
  /** 残っている学習中・再学習 */
  learning: Card[];
  /** 期日を過ぎた復習 */
  overdue: Card[];
  /** 今日が期日の復習 */
  dueToday: Card[];
  /** 今日の新規 */
  newCards: Card[];
  /** 兄弟の分離で翌学習日に送ったカード */
  deferred: Card[];
  /** 復帰中で翌学習日以降に回したカードの数 */
  postponed: number;
  catchUp: boolean;
  overdueCount: number;
  /** 今後 7 日の復習の負荷の 1 日平均 */
  loadAvg: number;
  /** 直近 14 日の定着率（記録がなければ null） */
  retention: number | null;
  newQuota: Record<string, number>;
  /** 上限を上げる提案（BR-SC-11） */
  suggestRaise: boolean;
  /** 今日すでに評価した枚数（通常の記録） */
  reviewedToday: number;
}

export function normalReviews(logs: readonly LogEntry[]): ReviewLog[] {
  return effectiveLogs(logs).filter((e): e is ReviewLog => e.type === 'review' && e.mode === 'normal');
}

/** 教材ごとの新規の一時停止（受講の操作記録の最後のもの） */
export function pausedDecks(logs: readonly LogEntry[]): Set<string> {
  const paused = new Set<string>();
  for (const e of effectiveLogs(logs)) {
    if (e.type === 'pause') paused.add(e.deckId);
    if (e.type === 'unpause' || e.type === 'enroll') paused.delete(e.deckId);
  }
  return paused;
}

export function newLimitOf(settings: Settings, deckId: string): number {
  return settings.newLimit[deckId] ?? DEFAULT_SETTINGS.newLimit;
}

export function retentionRate(logs: readonly LogEntry[], today: number, days: number = SCHEDULER.retentionDays): number | null {
  const rs = normalReviews(logs).filter((e) => e.shownState === 'reviewing' && e.day > today - days && e.day <= today);
  if (rs.length === 0) return null;
  return rs.filter((e) => e.rating !== 'fail').length / rs.length;
}

/** 兄弟の分離（BR-SC-07）：同じ学習日に、同じノートの別のカードを出していないか */
export class SiblingGuard {
  private used = new Map<string, Set<string>>();
  constructor(
    private catalog: Catalog,
    private enforce = true,
  ) {}
  static fromLogs(catalog: Catalog, logs: readonly LogEntry[], today: number, enforce = true): SiblingGuard {
    const g = new SiblingGuard(catalog, enforce);
    for (const e of normalReviews(logs)) {
      if (e.day !== today) continue;
      const c = catalog.byKey.get(cardKey(e.deckId, e.cardId));
      if (c) g.take(c);
    }
    return g;
  }
  canTake(c: Card): boolean {
    if (!this.enforce) return true;
    const s = this.used.get(c.noteKey);
    return !s || (s.size === 1 && s.has(c.key));
  }
  take(c: Card): void {
    let s = this.used.get(c.noteKey);
    if (!s) this.used.set(c.noteKey, (s = new Set()));
    s.add(c.key);
  }
}

export function buildDailyPlan(input: PlanInput): DailyPlan {
  const { catalog, logs, states, today, settings } = input;
  const enforceSiblings = input.options?.enforceSiblings ?? true;
  const enforceOrder = input.options?.enforceOrder ?? true;
  const st = (c: Card) => stateOf(states, c.key);
  const target = settings.dailyTarget;
  const guard = SiblingGuard.fromLogs(catalog, logs, today, enforceSiblings);
  const reviewedToday = normalReviews(logs).filter((e) => e.day === today).length;

  const active = catalog.cards.filter((c) => !isStopped(st(c)));
  const byOrder = (a: Card, b: Card) => a.noteOrder - b.noteOrder || a.typeOrder - b.typeOrder;
  // BR-SC-06：期日を過ぎた度合い（E ÷ I）の大きい順。弱さ（未想起の数）は使わない
  const overdueness = (c: Card) => {
    const s = st(c);
    return (today - s.last) / Math.max(1, s.ivl);
  };
  const byOverdue = (a: Card, b: Card) => overdueness(b) - overdueness(a) || byOrder(a, b);

  const learningAll = active.filter((c) => st(c).st === 'learning' || st(c).st === 'relearn').sort(byOrder);
  const reviewDue = active.filter((c) => st(c).st === 'review' && st(c).due <= today);
  const overdueAll = reviewDue.filter((c) => st(c).due < today).sort(byOverdue);
  const dueTodayAll = reviewDue.filter((c) => st(c).due === today).sort(byOverdue);

  // BR-SC-13：復帰
  const overdueCount = overdueAll.length;
  const catchUp = input.prevCatchUp ? overdueCount > target : overdueCount > SCHEDULER.catchUpFactor * target;

  // BR-SC-11：負荷と定着率
  const reviewCards = active.filter((c) => st(c).st === 'review');
  const loadAvg = reviewCards.filter((c) => st(c).due <= today + SCHEDULER.loadDays - 1).length / SCHEDULER.loadDays;
  const retention = retentionRate(logs, today);

  const deferred: Card[] = [];
  const pick = (list: Card[], cap: number): Card[] => {
    const out: Card[] = [];
    for (const c of list) {
      if (out.length >= cap) break;
      if (!guard.canTake(c)) {
        deferred.push(c);
        continue;
      }
      guard.take(c);
      out.push(c);
    }
    return out;
  };
  // 復帰中は、今日の分を 1 日の目安の枚数までにする（すでに評価した分も数える）
  let room = catchUp ? Math.max(0, target - reviewedToday) : Infinity;
  const learning = pick(learningAll, room);
  room -= learning.length;
  const overdue = pick(overdueAll, room);
  room -= overdue.length;
  const dueToday = pick(dueTodayAll, room);
  const postponed = catchUp ? overdueAll.length + dueTodayAll.length - overdue.length - dueToday.length : 0;

  // BR-SC-10・BR-SC-11：新規
  const paused = pausedDecks(logs);
  const seenNotes = new Set<string>();
  const seenGroups = new Set<string>();
  for (const c of catalog.cards) {
    if (!st(c).seen) continue;
    seenNotes.add(c.noteKey);
    for (const g of groupKeysOf(catalog.notes.get(c.noteKey)!)) seenGroups.add(`${c.deckId}/${g}`);
  }
  const newQuota: Record<string, number> = {};
  const newCards: Card[] = [];
  for (const deck of catalog.decks) {
    let q = newLimitOf(settings, deck.id);
    if (paused.has(deck.id) || catchUp) q = 0;
    else {
      if (loadAvg > target) q = 0;
      else if (loadAvg > target * 0.75) q = Math.floor(q / 2);
      if (retention !== null && retention < 0.8) q = Math.floor(q / 2);
    }
    const introducedToday = catalog.cards.filter((c) => c.deckId === deck.id && st(c).introDay === today).length;
    q = Math.max(0, q - introducedToday);
    newQuota[deck.id] = q;
    const deckCards = catalog.cards.filter((c) => c.deckId === deck.id);
    const candidates = deckCards.filter((c) => st(c).st === 'new').sort(byOrder);
    let taken = 0;
    for (const c of candidates) {
      if (taken >= q) break;
      const note = catalog.notes.get(c.noteKey)!;
      const prereqOk = note.prereq.every((p) =>
        p.includes(':') ? seenGroups.has(`${deck.id}/${p}`) : seenNotes.has(`${deck.id}/${p}`),
      );
      if (!prereqOk) continue;
      if (enforceOrder) {
        const earlier = deckCards.filter((s) => s.noteKey === c.noteKey && s.typeOrder < c.typeOrder);
        if (!earlier.every((s) => st(s).gradDay > 0 && st(s).gradDay < today)) continue;
      }
      if (!guard.canTake(c)) continue;
      guard.take(c);
      newCards.push(c);
      taken++;
    }
  }

  return {
    learning,
    overdue,
    dueToday,
    newCards,
    deferred,
    postponed: Math.max(0, postponed),
    catchUp,
    overdueCount,
    loadAvg,
    retention,
    newQuota,
    suggestRaise: !catchUp && retention !== null && retention >= 0.9 && loadAvg < target * 0.5,
    reviewedToday,
  };
}

export function planSize(p: DailyPlan): number {
  return p.learning.length + p.overdue.length + p.dueToday.length + p.newCards.length;
}

/** 今日の分を終えたあとの先取り（BR-SC-15）：期日の近い順。兄弟の分離は守る */
export function buildAheadList(input: PlanInput, limit: number): Card[] {
  const { catalog, logs, states, today } = input;
  const guard = SiblingGuard.fromLogs(catalog, logs, today, input.options?.enforceSiblings ?? true);
  const list = catalog.cards
    .filter((c) => stateOf(states, c.key).st === 'review' && stateOf(states, c.key).due > today)
    .sort((a, b) => stateOf(states, a.key).due - stateOf(states, b.key).due);
  const out: Card[] = [];
  for (const c of list) {
    if (out.length >= limit) break;
    if (!guard.canTake(c)) continue;
    guard.take(c);
    out.push(c);
  }
  return out;
}
