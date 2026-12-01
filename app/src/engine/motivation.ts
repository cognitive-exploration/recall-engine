// モチベーションの維持（07）。
// 報酬・継続の表示は、評価した枚数・学習した日・導入したカード数だけに依存させる（INV-07・BR-MO-01）。
// このモジュールの「励まし」の関数は、自己評価の値（rating）を読まない。

import type { Catalog } from './deck';
import { normalReviews } from './daily';
import { MOTIVATION } from './params';
import { stateOf } from './scheduler';
import type { CardState, Deck, LogEntry } from './types';

// ---- 励ましの指標（INV-07：自己評価の値に依存しない） ----

/** 学習した日（1 枚以上評価した学習日。BR-MO-03） */
export function studyDays(logs: readonly LogEntry[]): Set<number> {
  return new Set(normalReviews(logs).map((e) => e.day));
}

export function reviewedCount(logs: readonly LogEntry[]): number {
  return normalReviews(logs).length;
}

/** 導入したカード数：出題時の状態が「新規」だった記録の数 */
export function introducedCount(logs: readonly LogEntry[]): number {
  return new Set(normalReviews(logs).filter((e) => e.shownState === 'new').map((e) => `${e.deckId}/${e.cardId}`)).size;
}

/**
 * 継続日数（07 §2）。直近 7 学習日のうち 1 日までは、学習しなかった日があってもつながりを保つ。
 * 今日はまだ終わっていないので、今日学習していなければ昨日から数える。
 */
export function streakEndingAt(days: Set<number>, end: number): number {
  if (days.size === 0) return 0;
  const first = Math.min(...days);
  const misses: number[] = [];
  let count = 0;
  for (let d = end; d >= first; d--) {
    if (days.has(d)) {
      count++;
      continue;
    }
    if (misses.filter((m) => m - d < MOTIVATION.graceWindow).length >= MOTIVATION.graceMisses) break;
    misses.push(d);
  }
  return count;
}

export interface StreakInfo {
  current: number;
  best: number;
  total: number;
  studiedToday: boolean;
}

export function streakInfo(logs: readonly LogEntry[], today: number): StreakInfo {
  const days = studyDays(logs);
  const studiedToday = days.has(today);
  const current = streakEndingAt(days, studiedToday ? today : today - 1);
  let best = current;
  for (const d of days) best = Math.max(best, streakEndingAt(days, d));
  return { current, best, total: days.size, studiedToday };
}

export interface Milestone {
  kind: 'cards' | 'days';
  value: number;
}

/** BR-MO-14：達した節目 */
export function milestones(logs: readonly LogEntry[]): Milestone[] {
  const cards = introducedCount(logs);
  const days = studyDays(logs).size;
  return [
    ...MOTIVATION.cardMilestones.filter((v) => cards >= v).map((value) => ({ kind: 'cards' as const, value })),
    ...MOTIVATION.dayMilestones.filter((v) => days >= v).map((value) => ({ kind: 'days' as const, value })),
  ];
}

export function newMilestones(before: readonly LogEntry[], after: readonly LogEntry[]): Milestone[] {
  const had = new Set(milestones(before).map((m) => `${m.kind}:${m.value}`));
  return milestones(after).filter((m) => !had.has(`${m.kind}:${m.value}`));
}

// ---- 地図（BR-MO-12）：埋まり方は導入にだけ依存する ----

export interface MapCell {
  x: string;
  y: string;
  notes: number;
  introduced: boolean;
}

export interface DeckMap {
  xSystem: string;
  ySystem: string;
  xs: { id: string; name: string }[];
  ys: { id: string; name: string }[];
  cells: Map<string, MapCell>;
  filled: number;
  withNotes: number;
}

export function deckMap(deck: Deck, catalog: Catalog, states: Map<string, CardState>): DeckMap | null {
  if (!deck.map) return null;
  const { x, y } = deck.map;
  const cells = new Map<string, MapCell>();
  for (const note of deck.notes) {
    const introduced = catalog.cards.some(
      (c) => c.deckId === deck.id && c.noteKey === `${deck.id}/${note.id}` && stateOf(states, c.key).seen,
    );
    for (const gx of note.groups[x] ?? [])
      for (const gy of note.groups[y] ?? []) {
        const k = `${gx}|${gy}`;
        const cell = cells.get(k) ?? { x: gx, y: gy, notes: 0, introduced: false };
        cell.notes++;
        cell.introduced ||= introduced;
        cells.set(k, cell);
      }
  }
  const all = [...cells.values()];
  return {
    xSystem: x,
    ySystem: y,
    xs: deck.groupCatalog[x] ?? [],
    ys: deck.groupCatalog[y] ?? [],
    cells,
    filled: all.filter((c) => c.introduced).length,
    withNotes: all.length,
  };
}

// ---- 進捗（BR-MO-09）：定着は進捗として示してよい（報酬にはしない） ----

export function isRetained(s: CardState): boolean {
  return s.st === 'review' && s.ivl >= MOTIVATION.retainedInterval;
}

export interface DeckProgress {
  total: number;
  introduced: number;
  retained: number;
  groups: { id: string; name: string; total: number; introduced: number; retained: number }[];
}

export function deckProgress(deck: Deck, catalog: Catalog, states: Map<string, CardState>): DeckProgress {
  const cards = catalog.cards.filter((c) => c.deckId === deck.id);
  const sys = deck.primarySystem;
  const groups = (sys ? (deck.groupCatalog[sys] ?? []) : [])
    .map((g) => {
      const gc = cards.filter((c) => c.primaryGroups.includes(`${sys}:${g.id}`));
      return {
        id: g.id,
        name: g.name,
        total: gc.length,
        introduced: gc.filter((c) => stateOf(states, c.key).seen).length,
        retained: gc.filter((c) => isRetained(stateOf(states, c.key))).length,
      };
    })
    .filter((g) => g.total > 0);
  return {
    total: cards.length,
    introduced: cards.filter((c) => stateOf(states, c.key).seen).length,
    retained: cards.filter((c) => isRetained(stateOf(states, c.key))).length,
    groups,
  };
}

/** 復帰中に、通常の量に戻るまでの見込み日数（BR-MO-07） */
export function catchUpDays(overdueCount: number, dailyTarget: number): number {
  return Math.max(1, Math.ceil(overdueCount / Math.max(1, dailyTarget)));
}
