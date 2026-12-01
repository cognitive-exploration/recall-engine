// セッションの中の並び（06 §4）。
// BR-SC-05（優先順）、BR-SC-08（交互練習）、BR-SC-09（新規を散らす）、BR-SC-12（難所の再出題の上限）、
// SM-01（未想起は他のカードを 3 枚以上挟んで再出題）。

import type { Catalog } from './deck';
import type { DailyPlan } from './daily';
import { SCHEDULER } from './params';
import type { Card, CardState } from './types';

interface Requeued {
  card: Card;
  /** この枚数を出し終えたら再出題してよい */
  readyAt: number;
}

export class SessionQueue {
  private reviews: Card[];
  private news: Card[];
  private requeued: Requeued[] = [];
  private shownCount = 0;
  private reviewsSinceNew = 0;
  private lastGroups: string[] = [];
  private requeueCount = new Map<string, number>();
  /** 今日初めて導入するグループ（続けて出してよい。BR-SC-08 のただし書き） */
  private freshGroups: Set<string>;
  /** 今日の分のカード（重複なし） */
  readonly total: number;
  private finished = new Set<string>();

  constructor(
    plan: Pick<DailyPlan, 'learning' | 'overdue' | 'dueToday' | 'newCards'>,
    catalog: Catalog,
    states: Map<string, CardState>,
  ) {
    this.reviews = [...plan.learning, ...plan.overdue, ...plan.dueToday];
    this.news = [...plan.newCards];
    this.total = this.reviews.length + this.news.length;
    const seenGroups = new Set<string>();
    for (const c of catalog.cards) if (states.get(c.key)?.seen) c.primaryGroups.forEach((g) => seenGroups.add(g));
    this.freshGroups = new Set(this.news.flatMap((c) => c.primaryGroups).filter((g) => !seenGroups.has(g)));
  }

  get remaining(): number {
    return this.total - this.finished.size;
  }
  get doneCount(): number {
    return this.finished.size;
  }
  isEmpty(): boolean {
    return this.reviews.length === 0 && this.news.length === 0 && this.requeued.length === 0;
  }

  private sameGroup(c: Card): boolean {
    return c.primaryGroups.some((g) => this.lastGroups.includes(g));
  }
  private allowedConsecutive(c: Card, isNew: boolean): boolean {
    return isNew && c.primaryGroups.length > 0 && c.primaryGroups.every((g) => this.freshGroups.has(g));
  }
  /** BR-SC-08：直前と同じ主系統のグループを避けて、プールの先頭寄りから選ぶ */
  private takeFrom(pool: Card[], isNew: boolean): Card {
    let i = pool.findIndex((c) => !this.sameGroup(c) || this.allowedConsecutive(c, isNew));
    if (i < 0) i = 0;
    return pool.splice(i, 1)[0];
  }

  /** 次に出すカード。なければ null */
  next(): Card | null {
    const ready = this.requeued.findIndex((r) => r.readyAt <= this.shownCount);
    let card: Card;
    if (ready >= 0) {
      card = this.requeued.splice(ready, 1)[0].card;
    } else if (this.news.length > 0 && (this.reviews.length === 0 || this.reviewsSinceNew >= SCHEDULER.newEvery)) {
      card = this.takeFrom(this.news, true);
      this.reviewsSinceNew = 0;
    } else if (this.reviews.length > 0) {
      card = this.takeFrom(this.reviews, false);
      this.reviewsSinceNew++;
    } else if (this.requeued.length > 0) {
      // 挟むカードが残っていなければ、待たずに出す
      this.requeued.sort((a, b) => a.readyAt - b.readyAt);
      card = this.requeued.shift()!.card;
    } else {
      return null;
    }
    this.lastGroups = card.primaryGroups;
    this.shownCount++;
    return card;
  }

  /** 評価のあとに呼ぶ。未想起で学習中・再学習のままなら、同じセッションで再出題する */
  rated(card: Card, after: CardState): { requeued: boolean; leechCapped: boolean } {
    if (after.st === 'learning' || after.st === 'relearn') {
      const n = this.requeueCount.get(card.key) ?? 0;
      const leech = after.fails >= SCHEDULER.leechFails;
      if (leech && n >= SCHEDULER.leechRequeueMax) {
        this.finished.add(card.key);
        return { requeued: false, leechCapped: true };
      }
      this.requeueCount.set(card.key, n + 1);
      this.requeued.push({ card, readyAt: this.shownCount + SCHEDULER.requeueGap });
      return { requeued: true, leechCapped: false };
    }
    this.finished.add(card.key);
    return { requeued: false, leechCapped: false };
  }

  /** 取り消し：直前のカードをもう一度先頭に戻す */
  undo(card: Card): void {
    this.finished.delete(card.key);
    this.requeued = this.requeued.filter((r) => r.card.key !== card.key);
    this.reviews.unshift(card);
    this.shownCount = Math.max(0, this.shownCount - 1);
  }

  /** 保留したカードを外す */
  drop(card: Card): void {
    this.finished.add(card.key);
    this.requeued = this.requeued.filter((r) => r.card.key !== card.key);
  }
}
