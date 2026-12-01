// テスト用の教材と記録の作り方。
// MC_CardReview（spec/formal/tla/MC_CardReview.tla）と同じ形の教材を用意する：
//   a1・a2 は同じノート A の兄弟（a1 が先）、b1 は A を前提とする別ノート B のカード。

import { buildCatalog } from '../src/engine/deck';
import { SCHEDULER } from '../src/engine/params';
import type { CardTypeDef, Deck, LogEntry, Note, Rating, ReviewLog, Settings, ShownState } from '../src/engine/types';

const guide = { quick: 'q', slow: 's', fail: 'f' };

export function cardType(id: string, requires: string[]): CardTypeDef {
  return { id, name: id, front: [], back: [], backAux: [], answerKind: '正解', backHeading: '', requires, guide };
}

export function note(id: string, order: number, fields: string[], groups: Record<string, string[]> = {}, prereq: string[] = []): Note {
  return {
    id,
    order,
    fields: Object.fromEntries(fields.map((f) => [f, { kind: 'text' as const, text: f }])),
    groups,
    prereq,
  };
}

export function deck(id: string, notes: Note[], extra: Partial<Deck> = {}): Deck {
  return {
    id,
    version: '1',
    name: id,
    description: '',
    fields: [
      { name: 'x', type: 'text' },
      { name: 'y', type: 'text' },
    ],
    cardTypes: [cardType('t1', ['x']), cardType('t2', ['y'])],
    groupSystems: [{ name: 'G', field: 'x', pattern: '.' }],
    primarySystem: 'G',
    groupCatalog: {},
    refs: {},
    notes,
    ...extra,
  };
}

/** MC_CardReview と同じ構成：a1 = A:t1, a2 = A:t2, b1 = B:t1（B は A を前提とする） */
export function mcCatalog() {
  return buildCatalog([deck('mc', [note('A', 1, ['x', 'y'], { G: ['g1'] }), note('B', 2, ['x'], { G: ['g2'] }, ['A'])])]);
}
export const A1 = 'mc/A:t1';
export const A2 = 'mc/A:t2';
export const B1 = 'mc/B:t1';

export function settings(newLimit = 2, dailyTarget = 100): Settings {
  return { newLimit: { mc: newLimit }, dailyTarget, dayStartHour: 4 };
}

let seq = 0;
export const nextId = () => `L${++seq}`;

export function review(key: string, rating: Rating, day: number, shownState: ShownState, mode: 'normal' | 'play' = 'normal', sessionId = 's'): ReviewLog {
  const [deckId, cardId] = [key.slice(0, key.indexOf('/')), key.slice(key.indexOf('/') + 1)];
  const at = day * 86_400_000 + ++seq;
  return {
    id: nextId(),
    at,
    type: 'review',
    mode,
    deckId,
    cardId,
    sessionId,
    deckVersion: '1',
    schedulerVersion: SCHEDULER.version,
    day,
    shownAt: at,
    revealedAt: at,
    ratedAt: at,
    rating,
    shownState,
  };
}

export function op(type: 'suspend' | 'resume' | 'retire', key: string, day: number): LogEntry {
  const [deckId, cardId] = [key.slice(0, key.indexOf('/')), key.slice(key.indexOf('/') + 1)];
  return { id: nextId(), at: day * 86_400_000 + ++seq, type, deckId, cardId, day };
}

/** 決定的な乱数（mulberry32） */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
