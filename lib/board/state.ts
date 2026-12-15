// 白板狀態直接由比賽表推導，不另存暫存資料。

import { poolOrder, teamSize, type Format, type PastMatch } from "./suggest";

export interface BoardPlayer {
  id: string;
  name: string;
  level: number | null;
  state: "active" | "resting" | "left";
  waitingSince: number;
  userId: string | null;
  avatarUrl?: string | null;
}

export interface BoardMatchPlayer {
  playerId: string;
  team: 1 | 2;
  slot: number;
}

export interface BoardMatch {
  id: string;
  status: "planned" | "playing" | "finished";
  format: Format;
  court: number | null;
  queueOrder: number | null;
  startedAt: number | null;
  autoStarted: boolean;
  scoreA: number | null;
  scoreB: number | null;
  players: BoardMatchPlayer[];
}

export type PlayerStatus =
  | { kind: "playing"; court: number }
  | { kind: "planned"; group: number }
  | { kind: "queued" }
  | { kind: "resting" }
  | { kind: "left" };

export const STATUS_LABEL = {
  playing: "在場上",
  planned: "預排中",
  queued: "排隊中",
  resting: "休息",
  left: "已離開",
} as const;

export const MAX_COURT_NAME = 10;

/**
 * 場地顯示名稱。球館的場號不一定是 1、2、3（可能是 5–8 或 A–D），幹部可以自己取名：
 * 沒填 → 「3 號場」；填數字 → 「7 號場」；結尾已經有「場」→ 原樣；其他 → 「A 場」
 */
export function courtLabel(court: number, names?: readonly (string | null)[] | null): string {
  const name = names?.[court - 1]?.trim();
  if (!name) return `${court} 號場`;
  if (/^\d+$/.test(name)) return `${name} 號場`;
  if (name.endsWith("場")) return name;
  return `${name} 場`;
}

/** 場地名稱整理成剛好 courts 個，去頭尾空白、太長截斷；全部沒填回傳 null */
export function normalizeCourtNames(names: readonly (string | null)[] | null | undefined, courts: number): string[] | null {
  const out = Array.from({ length: courts }, (_, i) => (names?.[i] ?? "").trim().slice(0, MAX_COURT_NAME));
  return out.some(Boolean) ? out : null;
}

export function describeStatus(s: PlayerStatus, courtNames?: readonly (string | null)[] | null): string {
  if (s.kind === "playing") return `在場上・${courtLabel(s.court, courtNames)}`;
  if (s.kind === "planned") return `預排第 ${s.group} 組`;
  return STATUS_LABEL[s.kind];
}

export interface BoardView {
  courts: (BoardMatch | null)[]; // index = 場號 - 1
  planned: BoardMatch[];
  pool: BoardPlayer[]; // 簽到、未排入、狀態 active
  resting: BoardPlayer[];
  left: BoardPlayer[];
  status: Map<string, PlayerStatus>;
  gamesPlayed: Map<string, number>;
}

export function deriveBoard(courtCount: number, players: readonly BoardPlayer[], matches: readonly BoardMatch[]): BoardView {
  const gamesPlayed = new Map<string, number>(players.map((p) => [p.id, 0]));
  const status = new Map<string, PlayerStatus>();
  const courts: (BoardMatch | null)[] = Array.from({ length: courtCount }, () => null);

  for (const m of matches) {
    if (m.status === "finished") for (const mp of m.players) gamesPlayed.set(mp.playerId, (gamesPlayed.get(mp.playerId) ?? 0) + 1);
  }
  for (const m of matches) {
    if (m.status !== "playing" || m.court == null) continue;
    if (m.court >= 1 && m.court <= courtCount) courts[m.court - 1] = m;
    for (const mp of m.players) status.set(mp.playerId, { kind: "playing", court: m.court });
  }
  const planned = matches
    .filter((m) => m.status === "planned")
    .sort((a, b) => (a.queueOrder ?? 0) - (b.queueOrder ?? 0));
  planned.forEach((m, i) => {
    for (const mp of m.players) if (!status.has(mp.playerId)) status.set(mp.playerId, { kind: "planned", group: i + 1 });
  });

  const pool: BoardPlayer[] = [];
  const resting: BoardPlayer[] = [];
  const left: BoardPlayer[] = [];
  for (const p of players) {
    if (status.has(p.id)) continue;
    if (p.state === "left") {
      status.set(p.id, { kind: "left" });
      left.push(p);
    } else if (p.state === "resting") {
      status.set(p.id, { kind: "resting" });
      resting.push(p);
    } else {
      status.set(p.id, { kind: "queued" });
      pool.push(p);
    }
  }
  pool.sort((a, b) =>
    poolOrder(
      { ...a, gamesPlayed: gamesPlayed.get(a.id) ?? 0 },
      { ...b, gamesPlayed: gamesPlayed.get(b.id) ?? 0 },
    ),
  );
  return { courts, planned, pool, resting, left, status, gamesPlayed };
}

export function isFull(m: BoardMatch): boolean {
  return m.players.length === teamSize(m.format) * 2;
}

/**
 * 場地空出來時，預排第 1 組能不能自動上場：
 * 要坐滿，而且組內沒有人正在別的場上。
 */
export function autoStartCandidate(view: BoardView): { matchId: string; court: number } | null {
  const freeIndex = view.courts.findIndex((c) => c === null);
  const first = view.planned[0];
  if (freeIndex < 0 || !first || !isFull(first)) return null;
  const busy = first.players.some((mp) => {
    const s = view.status.get(mp.playerId);
    return s?.kind === "playing";
  });
  if (busy) return null;
  return { matchId: first.id, court: freeIndex + 1 };
}

export function pastMatches(matches: readonly BoardMatch[]): PastMatch[] {
  return matches
    .filter((m) => m.status !== "planned")
    .map((m) => ({
      team1: m.players.filter((p) => p.team === 1).map((p) => p.playerId),
      team2: m.players.filter((p) => p.team === 2).map((p) => p.playerId),
    }));
}

/** 語音播報文字：「2 號場：小明、阿華，對小美、大雄」 */
export function announcement(court: number, team1: string[], team2: string[], courtNames?: readonly (string | null)[] | null): string {
  return `${courtLabel(court, courtNames)}：${team1.join("、")}，對${team2.join("、")}`;
}

/**
 * 場地卡片的排列順序（照球館實際位置）。存下來的順序不合法
 * （場數改了、重複、缺號）時，保留還有效的部分，缺的場號依序補在後面。
 */
export function normalizeCourtOrder(order: readonly number[] | null | undefined, courts: number): number[] {
  const out: number[] = [];
  for (const c of order ?? []) if (Number.isInteger(c) && c >= 1 && c <= courts && !out.includes(c)) out.push(c);
  for (let c = 1; c <= courts; c++) if (!out.includes(c)) out.push(c);
  return out;
}

export const MAX_COURT_COLS = 6;

/**
 * 場地排法選項（每排幾面）。只列出會讓排數變少的欄數，
 * 例如 6 面場：每排 1、2、3、6 面（每排 4、5 面還是 2 排，多餘）。
 */
export function courtLayoutOptions(courts: number): { cols: number; rows: number }[] {
  const out: { cols: number; rows: number }[] = [];
  for (let cols = 1; cols <= Math.min(courts, MAX_COURT_COLS); cols++) {
    const rows = Math.ceil(courts / cols);
    if (out.length && out[out.length - 1].rows === rows) continue;
    out.push({ cols, rows });
  }
  return out;
}

/** 存下來的每排面數不合法（超過場數或上限）時改成自動 */
export function normalizeCourtCols(cols: number | null | undefined, courts: number): number | null {
  if (cols == null || !Number.isInteger(cols) || cols < 1) return null;
  return Math.min(cols, courts, MAX_COURT_COLS);
}

/** 把某個場地卡片移到另一個場地卡片的位置 */
export function moveCourtInOrder(order: readonly number[], court: number, toCourt: number): number[] {
  const from = order.indexOf(court);
  const to = order.indexOf(toCourt);
  if (from < 0 || to < 0 || from === to) return [...order];
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, court);
  return next;
}

/** 成員自己報到的開放時間；minutes 為 null 表示隨時可以報到 */
export function checkInOpensAt(startsAt: number, minutes: number | null | undefined): number | null {
  return minutes == null ? null : startsAt - minutes * 60_000;
}

/** 能不能取消簽到：打過或正在打的人不能刪（比賽紀錄要保留），只能改成已離開 */
export function canRemovePlayer(matches: readonly BoardMatch[], playerId: string): boolean {
  return !matches.some((m) => m.status !== "planned" && m.players.some((p) => p.playerId === playerId));
}
