// 学習日（02 §3）。学習者が決めた境目の時刻より前は、前日の学習日に数える。
// 学習日は「1970-01-01 からの日数」の整数で表す。

const DAY_MS = 86_400_000;

export function studyDay(ms: number, dayStartHour: number): number {
  const d = new Date(ms - dayStartHour * 3_600_000);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}

export function dayLabel(day: number): string {
  const d = new Date(day * DAY_MS);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}
