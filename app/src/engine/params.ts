// 出題規則の版（INV-09）と、その値。値はすべて仕様の初期値〔H〕（06・07）。
// 値・丸め方・揺らぎの決め方を変えたら version を上げる。

export const SCHEDULER = {
  version: 'sched-0.1.0',
  /** 06 §2.1 の倍率 */
  quickMul: 2.5,
  slowMul: 1.2,
  lapseMul: 0.3,
  /** BR-SC-04 */
  maxInterval: 365,
  /** BR-SC-03：3 日以上の間隔に ±5% */
  fuzzRatio: 0.05,
  fuzzMinInterval: 3,
  /** SM-01：未想起を他のカード 3 枚以上挟んで再出題 */
  requeueGap: 3,
  /** SM-01・BR-SC-12：難所 */
  leechFails: 8,
  leechRequeueMax: 2,
  /** BR-SC-09：復習 4 枚ごとに新規 1 枚 */
  newEvery: 4,
  /** BR-SC-11 */
  loadDays: 7,
  retentionDays: 14,
  /** BR-SC-13：期日切れが目安の 2 倍を超えたら復帰中 */
  catchUpFactor: 2,
} as const;

export type SchedulerParams = { [K in keyof typeof SCHEDULER]: K extends 'version' ? string : number };

export const MOTIVATION = {
  /** 07 §3 定着 */
  retainedInterval: 21,
  /** 07 §2 休みの許容：直近 7 学習日のうち 1 日まで */
  graceWindow: 7,
  graceMisses: 1,
  /** BR-MO-14 */
  cardMilestones: [10, 50, 100, 300, 1000],
  dayMilestones: [7, 30, 100, 365],
  /** BR-MO-13 */
  playCards: 10,
  playSeconds: 60,
} as const;

export const DEFAULT_SETTINGS = {
  newLimit: 10,
  dailyTarget: 100,
  dayStartHour: 4,
};
