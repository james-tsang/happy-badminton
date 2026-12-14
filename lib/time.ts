// 台灣時間固定 UTC+8，沒有日光節約，所以用固定偏移計算即可
export const TZ_OFFSET_MIN = 8 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 把 UTC Date 換成「台北牆上時間」的各欄位 */
export function taipeiParts(d: Date) {
  const t = new Date(d.getTime() + TZ_OFFSET_MIN * 60_000);
  return {
    year: t.getUTCFullYear(),
    month: t.getUTCMonth() + 1,
    day: t.getUTCDate(),
    weekday: t.getUTCDay(),
    hour: t.getUTCHours(),
    minute: t.getUTCMinutes(),
  };
}

/** 台北牆上時間 → UTC Date */
export function fromTaipei(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  return new Date(Date.UTC(year, month - 1, day, hour, minute) - TZ_OFFSET_MIN * 60_000);
}

/** "HH:MM" 或 "HH:MM:SS" → 分鐘數 */
export function parseTime(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

export function formatTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** 台北某天 00:00 往後 n 天 */
export function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * DAY_MS);
}

export function startOfTaipeiDay(d: Date): Date {
  const p = taipeiParts(d);
  return fromTaipei(p.year, p.month, p.day);
}

export const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

export function formatDate(d: Date): string {
  const p = taipeiParts(d);
  return `${p.month}/${p.day}（${WEEKDAYS[p.weekday]}）`;
}

export function formatDateTime(d: Date): string {
  const p = taipeiParts(d);
  return `${formatDate(d)} ${formatTime(p.hour * 60 + p.minute)}`;
}

export function formatClock(d: Date): string {
  const p = taipeiParts(d);
  return formatTime(p.hour * 60 + p.minute);
}

export function isSameTaipeiDay(a: Date, b: Date): boolean {
  const x = taipeiParts(a);
  const y = taipeiParts(b);
  return x.year === y.year && x.month === y.month && x.day === y.day;
}

/** YYYY-MM-DD（台北日期），給 <input type="date"> 用 */
export function taipeiDateString(d: Date): string {
  const p = taipeiParts(d);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}
