// 形式仕様 spec/formal/tla/CardReview.tla を、実装でも確かめる（DEC-009）。
//
// 1. 遷移表：TLA+ の Apply・Resume を TypeScript にそのまま写したもの（tla*）と、実装の applyReview・
//    resumeState が、同じ入力に対して同じ状態を返すことを、値の範囲を総当たりで確かめる。
//    形式モデルは倍率を整数の切り捨てで表し、揺らぎを扱わないので、実装もその設定で比べる。
// 2. 不変条件：MC_CardReview と同じ教材（a1・a2 は兄弟、b1 は a1 を前提）で、実装の
//    「今日の分」を出題の条件（Presentable）として乱択で状態を辿り、各手順で TLA+ の不変条件を確かめる。
// 3. 空振りでないこと：規則を外した構成（NoSiblingRule・NoOrderRule・ResumeLiteral）で、
//    対応する不変条件が実際に違反を検出することを確かめる。

import { describe, expect, it } from 'vitest';
import { buildDailyPlan, normalReviews } from '../src/engine/daily';
import { introducedCount, milestones, reviewedCount, streakInfo, studyDays } from '../src/engine/motivation';
import { SCHEDULER } from '../src/engine/params';
import { applyReview, effect, effectiveLogs, INITIAL_STATE, replay, resumeState, shownStateOf, stateOf } from '../src/engine/scheduler';
import type { CardState, LogEntry, Rating } from '../src/engine/types';
import { A1, A2, B1, mcCatalog, op, review, rng, settings } from './fixtures';

// ---------------------------------------------------------------- TLA+ の写し

interface TlaCard {
  st: string;
  ivl: number;
  due: number;
  last: number;
  lapse: number;
  seen: boolean;
  introDay: number;
  gradDay: number;
}
const div = (a: number, b: number) => Math.floor(a / b);

function tlaGraduate(s: TlaCard, d: number, iv: number): TlaCard {
  return { ...s, st: 'review', ivl: iv, due: d + iv, last: d, gradDay: s.gradDay === 0 ? d : s.gradDay };
}
function tlaApply(s: TlaCard, r: Rating, d: number, maxInterval: number): TlaCard {
  const s0 = s.st === 'new' ? { ...s, st: 'learning', seen: true, introDay: d } : s;
  if (s0.st === 'learning') return r === 'fail' ? { ...s0, last: d } : tlaGraduate(s0, d, 1);
  if (s0.st === 'review') {
    if (r === 'quick') {
      const B = Math.max(s0.ivl, d - s0.last);
      return tlaGraduate(s0, d, Math.min(maxInterval, Math.max(B + 1, div(B * 5, 2))));
    }
    if (r === 'slow') return tlaGraduate(s0, d, Math.min(maxInterval, Math.max(s0.ivl + 1, div(s0.ivl * 6, 5))));
    return { ...s0, st: 'relearn', lapse: s0.ivl, last: d };
  }
  if (s0.st === 'relearn') return r === 'fail' ? { ...s0, last: d } : tlaGraduate(s0, d, Math.max(1, div(s0.lapse * 3, 10)));
  throw new Error(s0.st);
}
function tlaResume(s: TlaCard, d: number, resumeLiteral = false): TlaCard {
  if (!s.seen) return { ...s, st: 'new' };
  if (resumeLiteral || s.gradDay > 0) return { ...s, st: 'review', due: d };
  return { ...s, st: 'learning' };
}

const toTla = (s: CardState): TlaCard => ({
  st: s.st,
  ivl: s.ivl,
  due: s.due,
  last: s.last,
  lapse: s.lapseIvl,
  seen: s.seen,
  introDay: s.introDay,
  gradDay: s.gradDay,
});

// ---------------------------------------------------------------- 1. 遷移表

describe('遷移表：06 §2.1 と SM-01（TLA+ の Apply・Resume と同じ）', () => {
  const MAX = 365;
  const params = { ...SCHEDULER, maxInterval: MAX };
  const ratings: Rating[] = ['quick', 'slow', 'fail'];

  it('すべての状態・評価・日付・間隔の組で、実装は形式モデルと同じ次の状態を返す', () => {
    let n = 0;
    for (const st of ['new', 'learning', 'review', 'relearn'] as const)
      for (const ivl of [0, 1, 2, 3, 5, 8, 13, 40, 200, 365])
        for (const last of [0, 1, 3, 10])
          for (const elapsed of [0, 1, 2, 5, 30, 400])
            for (const lapse of [0, 1, 4, 10, 100])
              for (const r of ratings) {
                if (st === 'review' && ivl === 0) continue; // 復習待ちは間隔を持つ（Inv_SC04_Interval）
                const d = last + elapsed;
                const due = last + ivl;
                if (st === 'review' && d < due) continue; // 期日前の出題（BR-SC-15）は形式モデルの範囲外
                const s: CardState = {
                  ...INITIAL_STATE,
                  st,
                  ivl,
                  due,
                  last,
                  lapseIvl: lapse,
                  seen: st !== 'new',
                  introDay: st === 'new' ? 0 : 1,
                  gradDay: st === 'review' || st === 'relearn' ? 1 : 0,
                };
                const got = applyReview(s, r, d, { params, noFuzz: true, round: Math.floor });
                expect(toTla(got)).toEqual(tlaApply(toTla(s), r, d, MAX));
                n++;
              }
    expect(n).toBeGreaterThan(5000);
  });

  it('保留からの再開は、DEC-009 の規則（間隔のないカードは学習中へ）に従う', () => {
    const cases: CardState[] = [
      INITIAL_STATE,
      { ...INITIAL_STATE, st: 'suspended', seen: true, introDay: 1 },
      { ...INITIAL_STATE, st: 'suspended', seen: true, introDay: 1, gradDay: 1, ivl: 3, due: 4 },
    ];
    for (const s of cases) expect(toTla(resumeState(s, 9))).toEqual(tlaResume(toTla(s), 9));
  });

  it('表の値（四捨五入・初期値）', () => {
    const base = { ...INITIAL_STATE, seen: true, introDay: 1, gradDay: 1 };
    const o = { noFuzz: true };
    // 学習中 → 復習待ち 1 日
    expect(applyReview({ ...base, st: 'learning' }, 'slow', 5, o)).toMatchObject({ st: 'review', ivl: 1, due: 6 });
    // 新規で未想起 → 学習中のまま（同じセッションで再出題）
    expect(applyReview(INITIAL_STATE, 'fail', 5, o)).toMatchObject({ st: 'learning', seen: true, introDay: 5, fails: 1 });
    // 即時想起：B = max(I, E)。I=4・E=6 → max(7, 15) = 15
    expect(applyReview({ ...base, st: 'review', ivl: 4, last: 10, due: 14 }, 'quick', 16, o).ivl).toBe(15);
    // 遅い想起：B = I。I=10 → max(11, 12) = 12
    expect(applyReview({ ...base, st: 'review', ivl: 10, last: 10, due: 20 }, 'slow', 25, o).ivl).toBe(12);
    // 未想起 → 再学習。再学習で思い出す → max(1, 10 × 0.3) = 3
    const lapsed = applyReview({ ...base, st: 'review', ivl: 10, last: 10, due: 20 }, 'fail', 20, o);
    expect(lapsed).toMatchObject({ st: 'relearn', lapseIvl: 10 });
    expect(applyReview(lapsed, 'quick', 20, o)).toMatchObject({ st: 'review', ivl: 3, due: 23 });
    // 上限 365 日（BR-SC-04）
    expect(applyReview({ ...base, st: 'review', ivl: 300, last: 0, due: 300 }, 'quick', 300, o).ivl).toBe(365);
    // 期日前（BR-SC-15）：B = E。I=10 で 2 日後に即時想起 → max(3, 5) = 5
    expect(applyReview({ ...base, st: 'review', ivl: 10, last: 10, due: 20 }, 'quick', 12, o).ivl).toBe(5);
  });

  it('揺らぎ（BR-SC-03）：3 日以上だけに ±5% 以内で、記録から再現できる', () => {
    const base = { ...INITIAL_STATE, seen: true, introDay: 1, gradDay: 1, st: 'review' as const };
    for (let i = 0; i < 200; i++) {
      const s = { ...base, ivl: 10 + i, last: 0, due: 10 + i };
      const plain = applyReview(s, 'quick', s.due, { noFuzz: true }).ivl;
      const a = applyReview(s, 'quick', s.due, { fuzzSeed: `c${i}@${i * 7}` }).ivl;
      const b = applyReview(s, 'quick', s.due, { fuzzSeed: `c${i}@${i * 7}` }).ivl;
      expect(a).toBe(b);
      expect(Math.abs(a - plain)).toBeLessThanOrEqual(Math.ceil(plain * 0.05));
    }
    const short = { ...base, ivl: 1, last: 0, due: 1 };
    expect(applyReview(short, 'slow', 1, { fuzzSeed: 'x@1' }).ivl).toBe(2);
  });
});

// ---------------------------------------------------------------- 2. 不変条件

interface WalkOptions {
  enforceSiblings?: boolean;
  enforceOrder?: boolean;
}

const MC = { NewLimit: 2, MaxDay: 4, MaxLog: 8 };

/** TLA+ の不変条件。違反した不変条件の名前を返す */
function violations(logs: LogEntry[], states: Map<string, CardState>, catalog = mcCatalog()): string[] {
  const v: string[] = [];
  const eff = effectiveLogs(logs);
  // Inv_02_Replay
  if (!sameStates(states, replay(logs))) v.push('Inv_02_Replay');
  // Inv_MD09_PlayNoEffect
  if (!sameStates(replay(logs), replay(logs.filter((e) => !(e.type === 'review' && e.mode === 'play'))))) v.push('Inv_MD09_PlayNoEffect');
  // Inv_06_NotStopped
  eff.forEach((e, i) => {
    if (e.type !== 'review') return;
    const before = stateOf(replay(eff.slice(0, i)), `${e.deckId}/${e.cardId}`);
    if (before.st === 'suspended' || before.st === 'retired') v.push('Inv_06_NotStopped');
  });
  for (const [, s] of states) {
    // Inv_SC04_Interval
    if (s.st === 'review' && !(s.ivl >= 1 && s.ivl <= SCHEDULER.maxInterval)) v.push('Inv_SC04_Interval');
  }
  // Inv_SC07_Siblings
  const rs = normalReviews(logs);
  for (const a of rs)
    for (const b of rs) {
      if (a.day !== b.day || a.cardId === b.cardId) continue;
      const na = catalog.byKey.get(`${a.deckId}/${a.cardId}`)!.noteKey;
      const nb = catalog.byKey.get(`${b.deckId}/${b.cardId}`)!.noteKey;
      if (na === nb) v.push('Inv_SC07_Siblings');
    }
  const st = (k: string) => stateOf(states, k);
  // Inv_SC10_Prereq
  if (st(B1).seen && !st(A1).seen) v.push('Inv_SC10_Prereq');
  // Inv_SC10_SiblingOrder
  if (st(A2).seen && !(st(A1).gradDay > 0 && st(A1).gradDay < st(A2).introDay)) v.push('Inv_SC10_SiblingOrder');
  // Inv_SC11_NewLimit
  for (let d = 1; d <= MC.MaxDay; d++) {
    if ([...states.values()].filter((s) => s.introDay === d).length > MC.NewLimit) v.push('Inv_SC11_NewLimit');
  }
  // Inv_07_RewardIgnoresRating
  const relabeled = logs.map((e) => (e.type === 'review' && e.mode === 'normal' ? { ...e, rating: 'quick' as const } : e));
  const metrics = (L: LogEntry[]) =>
    JSON.stringify([[...studyDays(L)].sort(), reviewedCount(L), introducedCount(L), streakInfo(L, MC.MaxDay), milestones(L)]);
  if (metrics(logs) !== metrics(relabeled)) v.push('Inv_07_RewardIgnoresRating');
  return [...new Set(v)];
}

function sameStates(a: Map<string, CardState>, b: Map<string, CardState>): boolean {
  const keys = new Set([...a.keys(), ...b.keys()]);
  for (const k of keys) if (JSON.stringify(stateOf(a, k)) !== JSON.stringify(stateOf(b, k))) return false;
  return true;
}

/**
 * 乱択で状態を辿る。TLA+ の Next と同じ行動：翌学習日・通常の出題・遊び・保留・再開・退役。
 * 通常の出題の条件（Presentable）には、実装の「今日の分」を使う。
 */
function walk(seed: number, o: WalkOptions = {}, steps = 30): { found: string[]; logs: LogEntry[] } {
  const rand = rng(seed);
  const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
  const catalog = mcCatalog();
  const keys = catalog.cards.map((c) => c.key);
  let day = 1;
  const logs: LogEntry[] = [];
  let states = new Map<string, CardState>(); // 1 件ずつ効果を当てて持つ（TLA+ の cs）
  const found = new Set<string>();
  let prevCatchUp = false;

  const record = (e: LogEntry) => {
    const snapshot = [...logs];
    logs.push(e);
    if (e.type === 'review' || e.type === 'suspend' || e.type === 'resume' || e.type === 'retire') {
      const k = `${e.deckId}/${e.cardId}`;
      const before = stateOf(states, k);
      states = new Map(states).set(k, effect(before, e));
      // RetiredStays
      if (before.st === 'retired' && stateOf(states, k).st !== 'retired') found.add('RetiredStays');
    }
    // AppendOnly
    if (JSON.stringify(logs.slice(0, snapshot.length)) !== JSON.stringify(snapshot)) found.add('AppendOnly');
  };

  for (let i = 0; i < steps && logs.length < MC.MaxLog; i++) {
    const plan = buildDailyPlan({ catalog, logs, states, today: day, settings: settings(MC.NewLimit), prevCatchUp, options: o });
    prevCatchUp = plan.catchUp;
    const presentable = [...plan.learning, ...plan.overdue, ...plan.dueToday, ...plan.newCards].map((c) => c.key);
    const st = (k: string) => stateOf(states, k);
    const actions: (() => void)[] = [];
    if (day < MC.MaxDay) actions.push(() => day++);
    for (const k of presentable)
      for (const r of ['quick', 'slow', 'fail'] as Rating[])
        actions.push(() => record(review(k, r, day, shownStateOf(st(k)))), () => record(review(k, r, day, shownStateOf(st(k)))));
    for (const k of keys) {
      const s = st(k);
      if (s.seen && s.st !== 'suspended' && s.st !== 'retired') actions.push(() => record(review(k, 'quick', day, 'reviewing', 'play')));
      if (s.st !== 'suspended' && s.st !== 'retired') actions.push(() => record(op('suspend', k, day)));
      if (s.st === 'suspended') actions.push(() => record(op('resume', k, day)));
      if (s.st !== 'retired' && rand() < 0.3) actions.push(() => record(op('retire', k, day)));
    }
    if (actions.length === 0) break;
    pick(actions)();
    for (const name of violations(logs, states, catalog)) found.add(name);
  }
  return { found: [...found], logs };
}

describe('不変条件：MC_CardReview と同じ教材で、実装の状態を乱択で辿る', () => {
  it('規則どおりの構成（CardReview.cfg に当たる）では、どの不変条件も破れない', () => {
    const all = new Set<string>();
    let reviews = 0;
    const reached = new Set<string>();
    for (let seed = 1; seed <= 1500; seed++) {
      const r = walk(seed);
      r.found.forEach((f) => all.add(f));
      reviews += normalReviews(r.logs).length;
      const fin = replay(r.logs);
      if (stateOf(fin, A2).seen) reached.add('a2 を導入');
      if (stateOf(fin, B1).seen) reached.add('b1 を導入');
      for (const s of fin.values()) reached.add(`状態 ${s.st}`);
      for (const e of r.logs) if (e.type === 'review' && e.mode === 'normal') reached.add(`出題時 ${e.shownState}`);
    }
    expect([...all]).toEqual([]);
    // 空振りでないこと：出題が起き、主な状態と導入の分岐に実際に届いている
    expect(reviews).toBeGreaterThan(1000);
    expect([...reached].sort()).toEqual(
      ['a2 を導入', 'b1 を導入', '状態 learning', '状態 new', '状態 relearn', '状態 retired', '状態 review', '状態 suspended',
       '出題時 learning', '出題時 new', '出題時 relearn', '出題時 reviewing'].sort(),
    );
  });

  it('兄弟の分離を外すと、BR-SC-07 の違反を検出する（CardReview_NoSiblingRule）', () => {
    const all = new Set<string>();
    for (let seed = 1; seed <= 1500 && !all.has('Inv_SC07_Siblings'); seed++)
      walk(seed, { enforceSiblings: false }).found.forEach((f) => all.add(f));
    expect(all).toContain('Inv_SC07_Siblings');
  });

  it('兄弟の導入順を外すと、BR-SC-10 の違反を検出する（CardReview_NoOrderRule）', () => {
    const all = new Set<string>();
    for (let seed = 1; seed <= 1500 && !all.has('Inv_SC10_SiblingOrder'); seed++)
      walk(seed, { enforceOrder: false }).found.forEach((f) => all.add(f));
    expect(all).toContain('Inv_SC10_SiblingOrder');
  });

  it('初版の SM-01（出題したことがあれば復習待ちへ再開）では、間隔のないカードが復習待ちに入る（CardReview_ResumeLiteral）', () => {
    // 新規 → 未想起（学習中）→ 保留 → 再開
    let s = applyReview(INITIAL_STATE, 'fail', 1);
    s = { ...s, st: 'suspended' };
    const literal = tlaResume(toTla(s), 2, true);
    expect(literal.st === 'review' && literal.ivl === 0).toBe(true); // Inv_SC04_Interval の違反
    const fixed = resumeState(s, 2);
    expect(fixed.st).toBe('learning'); // DEC-009 の修正後
  });

  it('遊びの記録・取消記録は、状態を変えない／打ち消す', () => {
    const logs: LogEntry[] = [review(A1, 'quick', 1, 'new')];
    const base = replay(logs);
    const withPlay = [...logs, review(A1, 'fail', 1, 'reviewing', 'play')];
    expect(sameStates(replay(withPlay), base)).toBe(true);
    const r = review(A1, 'fail', 2, 'reviewing');
    const withUndo: LogEntry[] = [...logs, r, { id: 'u1', at: r.at + 1, type: 'undo', target: r.id }];
    expect(sameStates(replay(withUndo), base)).toBe(true);
  });
});
