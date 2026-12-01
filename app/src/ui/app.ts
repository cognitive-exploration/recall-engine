// 画面。ホーム・出題・振り返り・遊びのラウンド・設定。

import { buildAheadList, buildDailyPlan, newLimitOf, normalReviews, pausedDecks, planSize, type DailyPlan } from '../engine/daily';
import { buildCatalog, type Catalog } from '../engine/deck';
import { dayLabel, studyDay } from '../engine/dates';
import {
  catchUpDays,
  deckMap,
  deckProgress,
  isRetained,
  milestones,
  newMilestones,
  streakInfo,
  type Milestone,
} from '../engine/motivation';
import { MOTIVATION, SCHEDULER } from '../engine/params';
import { cardKey, effect, INITIAL_STATE, replay, shownStateOf, stateOf } from '../engine/scheduler';
import { SessionQueue } from '../engine/session';
import type { Card, CardState, Deck, LogEntry, Rating, ReviewLog, Settings } from '../engine/types';
import { Store, type ExportFile } from '../store/db';
import { answerKindNote, esc, fmtMinutes, renderFields } from './render';

const IDLE_MS = 30 * 60_000; // SM-02：一定時間操作がなければ中断（初期値 30 分）

type Mode = 'daily' | 'ahead' | 'play';

interface Study {
  mode: Mode;
  sessionId: string;
  queue: SessionQueue;
  /** 遊びのラウンド用 */
  playList?: Card[];
  playIndex?: number;
  playDeadline?: number;
  playStartedAt?: number;
  playCount?: number;
  card: Card | null;
  shownAt: number;
  revealedAt: number | null;
  lastReview: { log: ReviewLog; card: Card } | null;
  logsAtStart: LogEntry[];
  statesAtStart: Map<string, CardState>;
  lastActivity: number;
  toasts: string[];
}

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export class App {
  private catalog: Catalog;
  private logs: LogEntry[] = [];
  private states = new Map<string, CardState>();
  private settings!: Settings;
  private catchUp = false;
  private study: Study | null = null;
  private view: 'home' | 'study' | 'summary' | 'settings' | 'play-result' = 'home';
  private summaryHtml = '';
  private timer: number | undefined;

  constructor(
    private root: HTMLElement,
    private store: Store,
    decks: Deck[],
  ) {
    this.catalog = buildCatalog(decks);
  }

  get today(): number {
    return studyDay(Date.now(), this.settings.dayStartHour);
  }

  async init(): Promise<void> {
    this.settings = await this.store.loadSettings();
    this.catchUp = (await this.store.getMeta<boolean>('catchUp')) ?? false;
    await this.reload();
    await this.syncDecks();
    this.root.addEventListener('click', (e) => this.onClick(e));
    this.root.addEventListener('change', (e) => this.onChange(e));
    document.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.checkIdle();
    });
    this.render();
  }

  private async reload(): Promise<void> {
    this.logs = await this.store.loadLogs();
    this.states = replay(this.logs);
  }

  private async append(...entries: LogEntry[]): Promise<void> {
    await this.store.append(...entries);
    this.logs.push(...entries);
  }

  /** 受講の開始と、教材の新しい版で消えたカードの退役（BR-DK-07） */
  private async syncDecks(): Promise<void> {
    const now = Date.now();
    const add: LogEntry[] = [];
    const enrolled = new Set(this.logs.filter((e) => e.type === 'enroll').map((e) => (e as { deckId: string }).deckId));
    for (const d of this.catalog.decks) if (!enrolled.has(d.id)) add.push({ id: uid(), at: now, type: 'enroll', deckId: d.id });
    for (const [key, s] of this.states) {
      if (this.catalog.byKey.has(key) || s.st === 'retired') continue;
      const [deckId, cardId] = [key.slice(0, key.indexOf('/')), key.slice(key.indexOf('/') + 1)];
      add.push({ id: uid(), at: now, type: 'retire', deckId, cardId, day: this.today });
    }
    if (add.length) {
      await this.append(...add);
      this.states = replay(this.logs);
    }
  }

  private plan(today = this.today, prevCatchUp = this.catchUp): DailyPlan {
    return buildDailyPlan({
      catalog: this.catalog,
      logs: this.logs,
      states: this.states,
      today,
      settings: this.settings,
      prevCatchUp,
    });
  }

  private refreshCatchUp(p: DailyPlan): void {
    if (p.catchUp !== this.catchUp) {
      this.catchUp = p.catchUp;
      void this.store.setMeta('catchUp', p.catchUp);
    }
  }

  private avgSeconds(): number {
    const ds = normalReviews(this.logs)
      .slice(-200)
      .map((e) => (e.ratedAt - e.shownAt) / 1000)
      .filter((s) => s > 0 && s < 600)
      .sort((a, b) => a - b);
    return ds.length >= 5 ? ds[Math.floor(ds.length / 2)] : 20;
  }

  // ---------------------------------------------------------------- 描画

  render(): void {
    clearInterval(this.timer);
    switch (this.view) {
      case 'home':
        this.root.innerHTML = this.homeHtml();
        break;
      case 'study':
        this.root.innerHTML = this.studyHtml();
        if (this.study?.mode === 'play') this.timer = window.setInterval(() => this.tickPlay(), 250);
        break;
      case 'summary':
      case 'play-result':
        this.root.innerHTML = this.summaryHtml;
        break;
      case 'settings':
        this.root.innerHTML = this.settingsHtml();
        break;
    }
    window.scrollTo(0, 0);
  }

  private homeHtml(): string {
    const p = this.plan();
    this.refreshCatchUp(p);
    const n = planSize(p);
    const reviews = p.learning.length + p.overdue.length + p.dueToday.length;
    const streak = streakInfo(this.logs, this.today);
    const anySeen = this.catalog.cards.some((c) => stateOf(this.states, c.key).seen);
    const ahead = buildAheadList(this.planInput(), 10);
    const parts: string[] = [];

    parts.push(`<header class="top"><h1>recall</h1><button class="icon" data-act="settings" aria-label="設定">⚙︎</button></header>`);

    if (p.catchUp) {
      parts.push(`<section class="notice">おかえりなさい。いまは<b>復帰中</b>です。今日の分は ${this.settings.dailyTarget} 枚までにしぼり、残りは次の日以降に回します。通常の量に戻るまで、${catchUpDays(p.overdueCount, this.settings.dailyTarget)} 日ほどの見込みです。</section>`);
    }

    if (n > 0) {
      const sec = (reviews + p.newCards.length * 1.5) * this.avgSeconds();
      parts.push(`<section class="today">
        <div class="today-label">${p.reviewedToday > 0 ? 'のこりの今日の分' : '今日の分'}</div>
        <div class="today-count"><b>${n}</b> 枚 <span class="muted">${fmtMinutes(sec)}</span></div>
        <div class="muted">復習 ${reviews} ・ 新しいカード ${p.newCards.length}${p.reviewedToday ? ` ・ 今日 ${p.reviewedToday} 枚評価済み` : ''}</div>
        <button class="primary big" data-act="start">${p.reviewedToday > 0 ? '続ける' : '始める'}</button>
      </section>`);
    } else {
      const doneToday = p.reviewedToday > 0;
      parts.push(`<section class="today done">
        <div class="today-count">${doneToday ? '今日の分 完了 ✓' : '今日の分はありません'}</div>
        <div class="muted">${doneToday ? `今日は ${p.reviewedToday} 枚評価しました。ここでやめても大丈夫です。` : '新しいカードが入るのを待っています。'}</div>
        <div class="row">
          ${ahead.length ? `<button data-act="ahead">先取りで ${ahead.length} 枚</button>` : ''}
          ${anySeen ? `<button data-act="play">遊びのラウンド（${MOTIVATION.playSeconds} 秒）</button>` : ''}
        </div>
      </section>`);
    }

    parts.push(`<section class="streak">
      <div><span class="flame">🔥</span> 継続 <b>${streak.current}</b> 日</div>
      <div class="muted">最長 ${streak.best} 日 ・ 通算 ${streak.total} 日${!streak.studiedToday && streak.current > 0 ? ' ・ 今日 1 枚でつながります' : ''}</div>
    </section>`);

    if (p.suggestRaise) {
      parts.push(`<section class="notice soft">思い出せている割合が高く、復習の量も軽めです。新しいカードの上限を上げてもよさそうです（設定から変えられます）。</section>`);
    }

    const leeches = this.catalog.cards.filter((c) => {
      const s = stateOf(this.states, c.key);
      return s.fails >= SCHEDULER.leechFails && s.st !== 'suspended' && s.st !== 'retired';
    });
    if (leeches.length) {
      parts.push(`<section class="notice soft">何度も思い出しにくいカードが ${leeches.length} 枚あります。カードの作りが合っていないのかもしれません。保留したり、メモに自分の言い方を残したりできます（出題の裏から）。</section>`);
    }

    for (const deck of this.catalog.decks) parts.push(this.deckHtml(deck));

    const ms = milestones(this.logs);
    if (ms.length) {
      parts.push(`<section><h2>節目</h2><div class="chips">${ms.map((m) => `<span class="chip">${esc(milestoneText(m))}</span>`).join('')}</div></section>`);
    }
    return parts.join('');
  }

  private deckHtml(deck: Deck): string {
    const pr = deckProgress(deck, this.catalog, this.states);
    const map = deckMap(deck, this.catalog, this.states);
    const pct = pr.total ? Math.round((pr.introduced / pr.total) * 100) : 0;
    let mapHtml = '';
    if (map) {
      const head = map.xs.map((x) => `<th title="${esc(x.name)}">${esc(x.id.replace(/^\D+/, ''))}</th>`).join('');
      const rows = map.ys
        .map((y) => {
          const tds = map.xs
            .map((x) => {
              const c = map.cells.get(`${x.id}|${y.id}`);
              const cls = c ? (c.introduced ? 'filled' : 'has') : '';
              return `<td class="${cls}" title="${esc(`${x.id} ${x.name} × ${y.id} ${y.name}`)}"></td>`;
            })
            .join('');
          return `<tr><th title="${esc(y.name)}">${esc(y.id)} <span class="axis-name">${esc(y.name)}</span></th>${tds}</tr>`;
        })
        .join('');
      mapHtml = `<details class="map" open><summary>地図：${esc(map.ySystem)} × ${esc(map.xSystem)} <span class="muted">埋まった升目 ${map.filled}（教材にある升目 ${map.withNotes}／全 ${map.xs.length * map.ys.length}）</span></summary>
        <div class="map-scroll"><table><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
        <div class="legend"><span class="sw filled"></span>導入した <span class="sw has"></span>まだ（教材にある） <span class="sw"></span>教材にない　列：${esc(map.xSystem)}（${map.xs.map((x) => `${esc(x.id)} ${esc(x.name)}`).join('、')}）</div>
      </details>`;
    }
    const groups = pr.groups
      .map((g) => `<li>${esc(g.id)} ${esc(g.name)} <span class="muted">導入 ${g.introduced}/${g.total} ・ 定着 ${g.retained}</span></li>`)
      .join('');
    return `<section class="deck">
      <h2>${esc(deck.name)}</h2>
      <div class="bar"><div style="width:${pct}%"></div></div>
      <div class="muted">導入 ${pr.introduced}/${pr.total} 枚（${pct}%）・ 定着 ${pr.retained} 枚${pausedDecks(this.logs).has(deck.id) ? ' ・ 新規は一時停止中' : ''}</div>
      ${mapHtml}
      ${groups ? `<details><summary>${esc(deck.primarySystem ?? '')}ごとの進み具合</summary><ul class="groups">${groups}</ul></details>` : ''}
    </section>`;
  }

  private studyHtml(): string {
    const s = this.study!;
    const card = s.card!;
    const deck = this.catalog.deckById.get(card.deckId)!;
    const note = this.catalog.notes.get(card.noteKey)!;
    const ct = deck.cardTypes.find((t) => t.id === card.cardTypeId)!;
    const st = stateOf(this.states, card.key);
    const isNew = st.st === 'new';
    const revealed = s.revealedAt !== null;
    const total = s.mode === 'play' ? s.playList!.length : s.queue.total;
    const done = s.mode === 'play' ? s.playCount! : s.queue.doneCount;
    const pct = total ? Math.round((done / total) * 100) : 0;
    const modeLabel = s.mode === 'play' ? '遊びのラウンド' : s.mode === 'ahead' ? '先取り' : '今日の分';

    const top = `<header class="study-top">
      <button class="link" data-act="end">${s.mode === 'play' ? 'やめる' : '終える'}</button>
      <div class="progress"><div class="bar"><div style="width:${pct}%"></div></div><span class="muted">${modeLabel} ${done}/${total}</span></div>
      ${s.mode === 'play' ? `<span class="timer" id="timer">${Math.max(0, Math.ceil((s.playDeadline! - Date.now()) / 1000))}</span>` : s.lastReview ? `<button class="link" data-act="undo" title="直前の評価を取り消す">↶ 取り消す</button>` : '<span></span>'}
    </header>`;

    const toasts = s.toasts.map((t) => `<div class="toast">${esc(t)}</div>`).join('');
    s.toasts = [];

    const front = `<div class="card-head"><span class="chip">${esc(ct.name)}</span>${isNew && s.mode !== 'play' ? '<span class="chip new">NEW</span>' : ''}</div>
      ${ct.prompt ? `<p class="prompt">${esc(ct.prompt)}</p>` : ''}
      ${renderFields(deck, note.fields, ct.front, revealed ? 'dim' : '')}`;

    if (!revealed) {
      // BR-MD-04：表を見せている間、裏の内容は画面に置かない
      return `${top}${toasts}<main class="card" data-act="reveal">${front}</main>
        <footer class="actions"><button class="primary big" data-act="reveal">答えを見る</button></footer>`;
    }

    const back = `<div class="back">
      <h3>${esc(ct.backHeading)}</h3>
      ${answerKindNote(ct)}
      ${renderFields(deck, note.fields, ct.back)}
      ${renderFields(deck, note.fields, ct.backAux, 'aux')}
      <details class="guide"><summary>評価の手引き</summary>
        <dl><dt>すぐ出た（即時想起）</dt><dd>${esc(ct.guide.quick)}</dd>
        <dt>時間がかかった（遅い想起）</dt><dd>${esc(ct.guide.slow)}</dd>
        <dt>出なかった（未想起）</dt><dd>${esc(ct.guide.fail)}</dd></dl>
        ${ct.guide.note ? `<p>${esc(ct.guide.note)}</p>` : ''}
      </details>
      <details class="memo"><summary>メモ（任意）</summary><textarea id="memo" rows="3" placeholder="自分の答え・別解・気づき"></textarea></details>
      ${s.mode !== 'play' ? `<button class="link small" data-act="suspend">このカードを保留する</button>` : ''}
    </div>`;

    return `${top}${toasts}<main class="card">${front}${back}</main>
      <footer class="actions rate">
        <button class="rate-fail" data-rate="fail"><b>出なかった</b><small>未想起</small></button>
        <button class="rate-slow" data-rate="slow"><b>時間がかかった</b><small>遅い想起</small></button>
        <button class="rate-quick" data-rate="quick"><b>すぐ出た</b><small>即時想起</small></button>
      </footer>`;
  }

  private settingsHtml(): string {
    const paused = pausedDecks(this.logs);
    const decks = this.catalog.decks
      .map(
        (d) => `<fieldset><legend>${esc(d.name)}</legend>
        <label>新しいカードの上限（1 日）<input type="number" min="0" max="200" data-set="newLimit" data-deck="${esc(d.id)}" value="${newLimitOf(this.settings, d.id)}"></label>
        <label class="check"><input type="checkbox" data-set="pause" data-deck="${esc(d.id)}" ${paused.has(d.id) ? 'checked' : ''}> 新しいカードの導入を一時停止する</label>
        <p class="muted small">教材 ${esc(d.id)} 版 ${esc(d.version)}${d.references ? `・参照先 ${esc(d.references.label)} ${esc(d.references.specVersion)}（${esc(d.references.commit.slice(0, 7))}）` : ''}</p>
      </fieldset>`,
      )
      .join('');
    const suspended = this.catalog.cards.filter((c) => stateOf(this.states, c.key).st === 'suspended');
    const susp = suspended.length
      ? `<ul class="suspended">${suspended
          .map((c) => `<li>${esc(c.cardId)} <button class="small" data-act="resume" data-key="${esc(c.key)}">再開</button></li>`)
          .join('')}</ul>`
      : '<p class="muted">保留したカードはありません。</p>';
    return `<header class="top"><button class="link" data-act="home">← もどる</button><h1>設定</h1><span></span></header>
      ${decks}
      <fieldset><legend>毎日の量</legend>
        <label>1 日の目安（復習の枚数）<input type="number" min="5" max="1000" data-set="dailyTarget" value="${this.settings.dailyTarget}"></label>
        <label>学習日の境目（時）<input type="number" min="0" max="12" data-set="dayStartHour" value="${this.settings.dayStartHour}"></label>
        <p class="muted small">境目より前の学習は、前の日に数えます。</p>
      </fieldset>
      <fieldset><legend>保留したカード</legend>${susp}</fieldset>
      <fieldset><legend>記録のバックアップ</legend>
        <p class="muted small">記録はこの端末のブラウザの中にあります。ときどき書き出して保存してください。</p>
        <div class="row"><button data-act="export">書き出す（JSON）</button><label class="button">読み込む<input type="file" accept="application/json,.json" data-set="import" hidden></label></div>
        <p class="muted small">記録 ${this.logs.length} 件 ・ 出題規則 ${SCHEDULER.version}</p>
      </fieldset>`;
  }

  // ---------------------------------------------------------------- 操作

  private planInput() {
    return { catalog: this.catalog, logs: this.logs, states: this.states, today: this.today, settings: this.settings, prevCatchUp: this.catchUp };
  }

  private async onClick(e: Event): Promise<void> {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act],[data-rate]');
    if (!el) return;
    if (el.dataset.rate) return this.rate(el.dataset.rate as Rating);
    switch (el.dataset.act) {
      case 'start':
        return this.startSession('daily');
      case 'ahead':
        return this.startSession('ahead');
      case 'play':
        return this.startSession('play');
      case 'reveal':
        return this.reveal();
      case 'end':
        return this.endSession('ended');
      case 'undo':
        return this.undo();
      case 'suspend':
        return this.suspendCurrent();
      case 'home':
        this.view = 'home';
        return this.render();
      case 'settings':
        this.view = 'settings';
        return this.render();
      case 'resume':
        return this.resumeCard(el.dataset.key!);
      case 'export':
        return this.exportLogs();
    }
  }

  private async onChange(e: Event): Promise<void> {
    const el = e.target as HTMLInputElement;
    const key = el.dataset.set;
    if (!key) return;
    if (key === 'import') return this.importLogs(el);
    if (key === 'pause') {
      await this.append({ id: uid(), at: Date.now(), type: el.checked ? 'pause' : 'unpause', deckId: el.dataset.deck! });
      return;
    }
    const n = Number(el.value);
    if (!Number.isFinite(n)) return;
    if (key === 'newLimit') this.settings.newLimit = { ...this.settings.newLimit, [el.dataset.deck!]: Math.max(0, Math.round(n)) };
    if (key === 'dailyTarget') this.settings.dailyTarget = Math.max(1, Math.round(n));
    if (key === 'dayStartHour') this.settings.dayStartHour = Math.min(12, Math.max(0, Math.round(n)));
    await this.store.saveSettings(this.settings);
  }

  private onKey(e: KeyboardEvent): void {
    if (this.view !== 'study' || !this.study?.card) return;
    if ((e.target as HTMLElement).tagName === 'TEXTAREA') return;
    if (this.study.revealedAt === null && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      void this.reveal();
    } else if (this.study.revealedAt !== null) {
      const r = ({ '1': 'fail', '2': 'slow', '3': 'quick' } as Record<string, Rating>)[e.key];
      if (r) void this.rate(r);
    }
  }

  private async startSession(mode: Mode): Promise<void> {
    const sessionId = uid();
    let queue: SessionQueue;
    let playList: Card[] | undefined;
    if (mode === 'daily') {
      const p = this.plan();
      this.refreshCatchUp(p);
      queue = new SessionQueue(p, this.catalog, this.states);
    } else if (mode === 'ahead') {
      queue = new SessionQueue({ learning: [], overdue: buildAheadList(this.planInput(), 10), dueToday: [], newCards: [] }, this.catalog, this.states);
    } else {
      const pool = this.catalog.cards.filter((c) => {
        const s = stateOf(this.states, c.key);
        return s.seen && s.st !== 'suspended' && s.st !== 'retired';
      });
      playList = shuffle(pool).slice(0, MOTIVATION.playCards);
      queue = new SessionQueue({ learning: [], overdue: [], dueToday: [], newCards: [] }, this.catalog, this.states);
    }
    await this.append({ id: uid(), at: Date.now(), type: 'session-start', sessionId });
    this.study = {
      mode,
      sessionId,
      queue,
      playList,
      playIndex: 0,
      playCount: 0,
      playStartedAt: Date.now(),
      playDeadline: Date.now() + MOTIVATION.playSeconds * 1000,
      card: null,
      shownAt: 0,
      revealedAt: null,
      lastReview: null,
      logsAtStart: [...this.logs],
      statesAtStart: new Map(this.states),
      lastActivity: Date.now(),
      toasts: [],
    };
    this.view = 'study';
    this.nextCard();
  }

  private nextCard(): void {
    const s = this.study!;
    let card: Card | null;
    if (s.mode === 'play') {
      card = s.playIndex! < s.playList!.length ? s.playList![s.playIndex!++] : null;
    } else {
      card = s.queue.next();
    }
    if (!card) {
      void this.endSession(s.mode === 'daily' ? 'completed' : 'ended');
      return;
    }
    s.card = card;
    s.shownAt = Date.now();
    s.revealedAt = null;
    this.render();
  }

  private async reveal(): Promise<void> {
    const s = this.study;
    if (!s?.card || s.revealedAt !== null) return;
    this.touch();
    s.revealedAt = Date.now();
    this.render();
  }

  private async rate(rating: Rating): Promise<void> {
    const s = this.study;
    // BR-MD-04：裏を開く前の評価は受け付けない
    if (!s?.card || s.revealedAt === null) return;
    this.touch();
    const card = s.card;
    const deck = this.catalog.deckById.get(card.deckId)!;
    const before = stateOf(this.states, card.key);
    const memo = (document.getElementById('memo') as HTMLTextAreaElement | null)?.value.trim();
    const now = Date.now();
    const log: ReviewLog = {
      id: uid(),
      at: now,
      type: 'review',
      mode: s.mode === 'play' ? 'play' : 'normal',
      deckId: card.deckId,
      cardId: card.cardId,
      sessionId: s.sessionId,
      deckVersion: deck.version,
      schedulerVersion: SCHEDULER.version,
      day: this.today,
      shownAt: s.shownAt,
      revealedAt: s.revealedAt,
      ratedAt: now,
      rating,
      shownState: shownStateOf(before),
      ...(memo ? { memo } : {}),
    };
    const logsBefore = [...this.logs];
    await this.append(log);
    if (s.mode === 'play') {
      s.playCount!++;
      s.lastReview = null;
      if (Date.now() >= s.playDeadline!) return this.endSession('ended');
      return this.nextCard();
    }
    const after = effect(before, log);
    this.states.set(card.key, after);
    s.lastReview = { log, card };
    const r = s.queue.rated(card, after);
    if (r.leechCapped) s.toasts.push('このカードは今日はここまでにします。保留やメモも使えます。');
    if (rating === 'fail' && after.fails === SCHEDULER.leechFails)
      s.toasts.push('何度も出てこないカードです。作りが合っていないのかもしれません。保留もできます。');
    for (const m of newMilestones(logsBefore, this.logs)) s.toasts.push(`🎉 ${milestoneText(m)}`);
    this.nextCard();
  }

  private async undo(): Promise<void> {
    const s = this.study;
    if (!s?.lastReview) return;
    this.touch();
    const { log, card } = s.lastReview;
    // INV-01：元の記録は消さず、取消記録を追記する
    await this.append({ id: uid(), at: Date.now(), type: 'undo', target: log.id });
    this.states = replay(this.logs);
    s.lastReview = null;
    s.queue.undo(card);
    this.nextCard();
  }

  private async suspendCurrent(): Promise<void> {
    const s = this.study;
    if (!s?.card) return;
    const card = s.card;
    await this.append({ id: uid(), at: Date.now(), type: 'suspend', deckId: card.deckId, cardId: card.cardId, day: this.today });
    this.states = replay(this.logs);
    s.queue.drop(card);
    s.lastReview = null;
    s.toasts.push('保留しました。設定から再開できます。');
    this.nextCard();
  }

  private async resumeCard(key: string): Promise<void> {
    const c = this.catalog.byKey.get(key);
    if (!c) return;
    await this.append({ id: uid(), at: Date.now(), type: 'resume', deckId: c.deckId, cardId: c.cardId, day: this.today });
    this.states = replay(this.logs);
    this.render();
  }

  private touch(): void {
    if (this.study) this.study.lastActivity = Date.now();
  }

  private checkIdle(): void {
    if (this.view === 'study' && this.study && Date.now() - this.study.lastActivity > IDLE_MS) {
      void this.endSession('ended');
    }
  }

  private tickPlay(): void {
    const s = this.study;
    if (!s || s.mode !== 'play') return;
    const left = Math.max(0, Math.ceil((s.playDeadline! - Date.now()) / 1000));
    const t = document.getElementById('timer');
    if (t) t.textContent = String(left);
    if (left <= 0) void this.endSession('ended');
  }

  /** SM-02：完了・中断。中断を失敗として扱わない（BR-MO-05） */
  private async endSession(outcome: 'completed' | 'ended'): Promise<void> {
    const s = this.study;
    if (!s) return;
    this.study = null;
    clearInterval(this.timer);
    await this.append({ id: uid(), at: Date.now(), type: 'session-end', sessionId: s.sessionId, outcome });
    if (s.mode === 'play') {
      const secs = Math.round((Math.min(Date.now(), s.playDeadline!) - s.playStartedAt!) / 1000);
      // BR-MO-13：結果は評価した枚数と時間だけ。自己評価の値で点を付けない
      this.summaryHtml = `<section class="summary"><h2>遊びのラウンド</h2>
        <div class="big-num">${s.playCount} 枚</div><div class="muted">${secs} 秒</div>
        <p class="muted">遊びの記録は、復習の予定を変えません。</p>
        <div class="row"><button data-act="play">もう一回</button><button class="primary" data-act="home">ホームへ</button></div></section>`;
      this.view = 'play-result';
      return this.render();
    }
    this.summaryHtml = this.summary(s, outcome);
    this.view = 'summary';
    this.render();
  }

  /** BR-MO-08：振り返り */
  private summary(s: Study, outcome: 'completed' | 'ended'): string {
    const mine = normalReviews(this.logs).filter((e) => e.sessionId === s.sessionId);
    const cards = new Set(mine.map((e) => cardKey(e.deckId, e.cardId)));
    const introduced = new Set(mine.filter((e) => e.shownState === 'new').map((e) => cardKey(e.deckId, e.cardId))).size;
    const reachedRetained = [...cards].filter(
      (k) => !isRetained(s.statesAtStart.get(k) ?? INITIAL_STATE) && isRetained(stateOf(this.states, k)),
    ).length;
    const tomorrow = planSize(this.plan(this.today + 1));
    const ms = newMilestones(s.logsAtStart, this.logs);
    const head =
      outcome === 'completed' && s.mode === 'daily'
        ? '<h2>今日の分 完了 ✓</h2><p>おつかれさまでした。続けるかどうかは自由です。</p>'
        : '<h2>ここまでの記録</h2><p class="muted">途中で終えても、ここまでの記録はすべて残っています。</p>';
    const streak = streakInfo(this.logs, this.today);
    const p = this.plan();
    const ahead = buildAheadList(this.planInput(), 10);
    return `<section class="summary">${head}
      <ul class="stats">
        <li><b>${mine.length}</b> 回評価（${cards.size} 枚）</li>
        <li><b>${introduced}</b> 枚を新しく導入</li>
        <li><b>${reachedRetained}</b> 枚が定着に達した</li>
        <li>🔥 継続 <b>${streak.current}</b> 日</li>
        <li class="muted">次の学習日（${dayLabel(this.today + 1)}）の今日の分：約 ${tomorrow} 枚</li>
      </ul>
      ${ms.map((m) => `<div class="toast static">🎉 ${esc(milestoneText(m))}</div>`).join('')}
      <div class="row">
        ${planSize(p) > 0 ? '<button data-act="start">のこりを続ける</button>' : ''}
        ${planSize(p) === 0 && ahead.length ? `<button data-act="ahead">先取りで ${ahead.length} 枚</button>` : ''}
        ${planSize(p) === 0 ? `<button data-act="play">遊びのラウンド</button>` : ''}
        <button class="primary" data-act="home">ホームへ</button>
      </div></section>`;
  }

  private async exportLogs(): Promise<void> {
    const data = await this.store.exportAll();
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `recall-engine-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  private async importLogs(input: HTMLInputElement): Promise<void> {
    const f = input.files?.[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text()) as ExportFile;
      const n = await this.store.importFile(data);
      this.settings = await this.store.loadSettings();
      await this.reload();
      alert(`${n} 件の記録を読み込みました。`);
    } catch (err) {
      alert(`読み込めませんでした：${(err as Error).message}`);
    }
    this.render();
  }
}

function milestoneText(m: Milestone): string {
  return m.kind === 'cards' ? `導入したカード ${m.value} 枚` : `学習した日 ${m.value} 日`;
}

function shuffle<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}
