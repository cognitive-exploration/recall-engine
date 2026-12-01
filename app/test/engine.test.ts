// 出題・セッション・モチベーション・教材の規則のテスト。

import { describe, expect, it } from 'vitest';
import decks from '../src/generated/decks.json';
import { buildAheadList, buildDailyPlan, planSize } from '../src/engine/daily';
import { buildCatalog } from '../src/engine/deck';
import { deckMap, introducedCount, streakEndingAt, streakInfo, studyDays } from '../src/engine/motivation';
import { replay, stateOf } from '../src/engine/scheduler';
import { SessionQueue } from '../src/engine/session';
import type { Card, CardState, Deck, LogEntry } from '../src/engine/types';
import { A1, A2, B1, deck, mcCatalog, note, op, review, settings } from './fixtures';

const plan = (catalog = mcCatalog(), logs: LogEntry[] = [], today = 1, s = settings(), prevCatchUp = false) =>
  buildDailyPlan({ catalog, logs, states: replay(logs), today, settings: s, prevCatchUp });
const keys = (cs: Card[]) => cs.map((c) => c.key);

describe('今日の分（06）', () => {
  it('BR-SC-10：導入順・前提・兄弟の導入順に従って新規を選ぶ', () => {
    // 1 日目：a1 だけ（a2 は兄弟の二枚目、b1 は前提 A が未導入）
    expect(keys(plan().newCards)).toEqual([A1]);
    // a1 を導入した翌日：b1 は前提を満たす。a2 は a1 が復習待ちになって 1 学習日たったが、a1 が今日期日なので兄弟の分離で出ない
    const logs = [review(A1, 'quick', 1, 'new')];
    const p2 = plan(undefined, logs, 2);
    expect(keys(p2.dueToday)).toEqual([A1]);
    expect(keys(p2.newCards)).toEqual([B1]);
    // a1 を 2 日目に復習したら、3 日目は a2 を導入できる（a1 の期日はまだ先）
    logs.push(review(A1, 'quick', 2, 'reviewing'));
    expect(keys(plan(undefined, logs, 3).newCards)).toContain(A2);
  });

  it('BR-SC-07：兄弟の期日が重なったら、後のカードを翌学習日に送る（期日は書き換えない）', () => {
    const logs = [review(A1, 'quick', 1, 'new'), review(A2, 'quick', 3, 'new')];
    // a1：期日 2。a2：期日 4。5 日目には両方とも期日切れ
    const p = plan(undefined, logs, 5);
    expect(p.overdue.length).toBe(1);
    expect(keys(p.deferred)).toEqual([A2]);
    expect(stateOf(replay(logs), A2).due).toBe(4);
  });

  it('BR-SC-07：今日すでに評価したカードの兄弟は出さない', () => {
    const logs = [review(A1, 'quick', 1, 'new'), review(A2, 'quick', 3, 'new'), review(A1, 'slow', 6, 'reviewing')];
    const p = plan(undefined, logs, 6);
    expect(keys([...p.overdue, ...p.dueToday])).not.toContain(A2);
  });

  it('BR-SC-11：新規の上限と、今日すでに導入した分', () => {
    const cat = buildCatalog([deck('mc', [1, 2, 3, 4, 5].map((i) => note(`N${i}`, i, ['x'])))]);
    expect(plan(cat, [], 1, settings(3)).newCards.length).toBe(3);
    const logs = [review('mc/N1:t1', 'quick', 1, 'new')];
    expect(plan(cat, logs, 1, settings(3)).newCards.length).toBe(2);
  });

  it('BR-SC-11：定着率が 80% 未満なら半分、負荷が目安を超えたら 0', () => {
    const cat = buildCatalog([deck('mc', Array.from({ length: 30 }, (_, i) => note(`N${i}`, i, ['x'])))]);
    const logs: LogEntry[] = [];
    for (let i = 0; i < 10; i++) logs.push(review(`mc/N${i}:t1`, 'quick', 1, 'new'));
    for (let i = 0; i < 10; i++) logs.push(review(`mc/N${i}:t1`, i < 5 ? 'fail' : 'quick', 2, 'reviewing'));
    const p = plan(cat, logs, 3, settings(10, 100));
    expect(p.retention).toBe(0.5);
    expect(p.newQuota.mc).toBe(5);
    // 1 日の目安 1 枚：負荷（7 日に 5 枚以上）が目安を超える
    expect(plan(cat, logs, 3, settings(10, 0.5)).newQuota.mc).toBe(0);
  });

  it('BR-SC-13：期日切れが目安の 2 倍を超えたら復帰中。今日の分は目安まで、新規は 0。目安以下で終わる', () => {
    const cat = buildCatalog([deck('mc', Array.from({ length: 30 }, (_, i) => note(`N${i}`, i, ['x'])))]);
    const logs: LogEntry[] = [];
    for (let i = 0; i < 25; i++) logs.push(review(`mc/N${i}:t1`, 'quick', 1, 'new'));
    const s = settings(10, 10);
    const p = plan(cat, logs, 20, s);
    expect(p.catchUp).toBe(true);
    expect(planSize(p)).toBe(10);
    expect(p.newCards.length).toBe(0);
    expect(p.postponed).toBe(15);
    // 目安（10）を超えている間は、2 倍以下でも復帰中が続く
    for (let i = 0; i < 12; i++) logs.push(review(`mc/N${i}:t1`, 'quick', 20, 'reviewing'));
    expect(plan(cat, logs, 21, s, true).catchUp).toBe(true); // のこり 13
    for (let i = 12; i < 16; i++) logs.push(review(`mc/N${i}:t1`, 'quick', 21, 'reviewing'));
    expect(plan(cat, logs, 22, s, true).catchUp).toBe(false); // のこり 9
  });

  it('BR-SC-06：復習は期日を過ぎた度合いの順。未想起の多さでは前に寄せない', () => {
    const cat = buildCatalog([deck('mc', [note('P', 1, ['x']), note('Q', 2, ['x'])])]);
    const logs = [
      review('mc/P:t1', 'fail', 1, 'new'),
      review('mc/P:t1', 'fail', 1, 'learning'),
      review('mc/P:t1', 'quick', 1, 'learning'), // P：弱いが、期日 2
      review('mc/Q:t1', 'quick', 1, 'new'),
      review('mc/Q:t1', 'quick', 2, 'reviewing'), // Q：間隔 3、期日 5
    ];
    // 9 日目：P は E/I = 8/1、Q は 7/3。P が先
    expect(keys(plan(cat, logs, 9).overdue)).toEqual(['mc/P:t1', 'mc/Q:t1']);
  });

  it('INV-06：保留・退役のカードは今日の分に入らない', () => {
    const logs = [review(A1, 'quick', 1, 'new'), op('suspend', A1, 1)];
    const all = (p: ReturnType<typeof plan>) => keys([...p.learning, ...p.overdue, ...p.dueToday, ...p.newCards]);
    expect(all(plan(undefined, logs, 5))).not.toContain(A1);
    logs.push(op('resume', A1, 5));
    expect(keys(plan(undefined, logs, 5).dueToday)).toEqual([A1]); // 期日は再開した日
  });

  it('BR-SC-15：先取りは期日の近い順で、兄弟の分離を守る', () => {
    const logs = [review(A1, 'quick', 1, 'new'), review(B1, 'quick', 2, 'new')];
    const ahead = buildAheadList({ catalog: mcCatalog(), logs, states: replay(logs), today: 1, settings: settings(), prevCatchUp: false }, 10);
    expect(keys(ahead)).toEqual([A1, B1]);
  });
});

describe('セッションの並び（06 §4）', () => {
  const cat = buildCatalog([
    deck(
      'mc',
      Array.from({ length: 12 }, (_, i) => note(`N${i}`, i, ['x'], { G: [i < 6 ? 'g1' : 'g2'] })),
    ),
  ]);
  const states = new Map<string, CardState>();
  const cards = cat.cards;

  it('SM-01：未想起のカードは、他のカードを 3 枚以上挟んでから再出題する', () => {
    const q = new SessionQueue({ learning: [], overdue: cards.slice(0, 6), dueToday: [], newCards: [] }, cat, states);
    const first = q.next()!;
    q.rated(first, { ...stateOf(states, first.key), st: 'relearn', fails: 1 });
    const order: string[] = [];
    for (let c = q.next(); c; c = q.next()) {
      order.push(c.key);
      q.rated(c, { ...stateOf(states, c.key), st: 'review' });
    }
    expect(order.indexOf(first.key)).toBeGreaterThanOrEqual(3);
  });

  it('BR-SC-08：直前と同じ主系統のグループを、他に候補があれば避ける', () => {
    const list = [cards[0], cards[1], cards[2], cards[6], cards[7], cards[8]]; // g1,g1,g1,g2,g2,g2
    const q = new SessionQueue({ learning: [], overdue: list, dueToday: [], newCards: [] }, cat, states);
    const groups: string[] = [];
    for (let c = q.next(); c; c = q.next()) {
      groups.push(c.primaryGroups[0]);
      q.rated(c, { ...stateOf(states, c.key), st: 'review' });
    }
    for (let i = 1; i < groups.length; i++) expect(groups[i]).not.toBe(groups[i - 1]);
  });

  it('BR-SC-09：新規は復習 4 枚ごとに 1 枚、散らして出す', () => {
    const q = new SessionQueue({ learning: [], overdue: cards.slice(0, 8), dueToday: [], newCards: cards.slice(8, 10) }, cat, states);
    const seq: string[] = [];
    for (let c = q.next(); c; c = q.next()) {
      seq.push(c.key);
      q.rated(c, { ...stateOf(states, c.key), st: 'review' });
    }
    expect(seq.indexOf(cards[8].key) >= 4 || seq.indexOf(cards[9].key) >= 4).toBe(true);
    expect(seq.slice(0, 4).every((k) => cards.slice(0, 8).some((c) => c.key === k))).toBe(true);
    expect(seq.slice(-1)[0]).not.toBe(undefined);
    expect(q.remaining).toBe(0);
  });

  it('BR-SC-12：難所は同じセッションで 2 回までしか再出題しない', () => {
    const q = new SessionQueue({ learning: [cards[0]], overdue: [], dueToday: [], newCards: [] }, cat, states);
    let shows = 0;
    for (let c = q.next(); c; c = q.next()) {
      shows++;
      q.rated(c, { ...stateOf(states, c.key), st: 'relearn', fails: 9 });
    }
    expect(shows).toBe(3);
  });
});

describe('モチベーション（07）', () => {
  it('継続日数：直近 7 日のうち 1 日までの休みはつながる。2 日休むと途切れる', () => {
    expect(streakEndingAt(new Set([1, 2, 3, 5, 6]), 6)).toBe(5);
    expect(streakEndingAt(new Set([1, 2, 4, 6, 7]), 7)).toBe(3);
    expect(streakEndingAt(new Set([1, 2, 3]), 3)).toBe(3);
  });

  it('継続日数：今日まだ学習していなければ、昨日までで数える。最長・通算は残る', () => {
    const logs = [1, 2, 3].map((d) => review(A1, 'quick', d, 'reviewing'));
    expect(streakInfo(logs, 4)).toMatchObject({ current: 3, studiedToday: false });
    const later = [...logs, review(A1, 'quick', 20, 'reviewing')];
    expect(streakInfo(later, 20)).toMatchObject({ current: 1, best: 3, total: 4 });
  });

  it('INV-07：遊びの記録は学習した日・導入数に数えない', () => {
    const logs = [review(A1, 'quick', 1, 'new'), review(A1, 'quick', 2, 'reviewing', 'play')];
    expect([...studyDays(logs)]).toEqual([1]);
    expect(introducedCount(logs)).toBe(1);
  });

  it('BR-MO-12：地図の升目は導入したときに埋まる（評価の値によらない）', () => {
    const d: Deck = {
      ...deck('mc', [note('A', 1, ['x', 'y'], { X: ['x1'], Y: ['y1'] }), note('B', 2, ['x'], { X: ['x2'], Y: ['y1'] })]),
      map: { x: 'X', y: 'Y' },
      groupCatalog: { X: [{ id: 'x1', name: '' }, { id: 'x2', name: '' }], Y: [{ id: 'y1', name: '' }] },
    };
    const cat = buildCatalog([d]);
    const failOnly = [review('mc/A:t1', 'fail', 1, 'new')];
    const m = deckMap(d, cat, replay(failOnly))!;
    expect(m.filled).toBe(1);
    expect(m.withNotes).toBe(2);
    expect(m.cells.get('x1|y1')!.introduced).toBe(true);
  });
});

describe('教材 cognitive-exploration（生成した教材データ）', () => {
  const ds = decks as unknown as Deck[];
  const ce = ds.find((d) => d.id === 'cognitive-exploration')!;
  const cat = buildCatalog([ce]);

  it('ノートごとに分解・組み立ての 2 枚ができ、兄弟の導入順は分解が先', () => {
    expect(cat.cards.length).toBe(ce.notes.length * 2);
    expect(cat.cards[0].cardId).toBe('CE-N0001:decompose');
    expect(keys(plan(cat, [], 1, { newLimit: {}, dailyTarget: 100, dayStartHour: 4 }).newCards).every((k) => k.endsWith(':decompose'))).toBe(true);
  });

  it('BR-MD-05・06：唯一の正解のないカード型は、裏の性質と「未想起にしない」手引きを持つ', () => {
    for (const ct of ce.cardTypes) {
      expect(['一例', '代表例']).toContain(ct.answerKind);
      expect(ct.guide.note).toMatch(/未想起.*にしない/);
    }
  });

  it('BR-DK-03・04：参照はすべて生成した表で表示名に解決でき、参照先のコミットを持つ', () => {
    for (const n of ce.notes)
      for (const [name, v] of Object.entries(n.fields)) {
        if (v.kind !== 'ref') continue;
        const sys = ce.fields.find((f) => f.name === name)!.system!;
        for (const id of v.ids) expect(ce.refs[sys][id]?.name).toBeTruthy();
      }
    expect(ce.references?.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(ce.groupCatalog['様相'].length).toBe(12);
    expect(ce.groupCatalog['認知操作'].length).toBe(16);
  });
});
