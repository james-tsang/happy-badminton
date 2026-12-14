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

export function describeStatus(s: PlayerStatus): string {
  if (s.kind === "playing") return `在場上・${s.court} 號場`;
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
export function announcement(court: number, team1: string[], team2: string[]): string {
  return `${court} 號場：${team1.join("、")}，對${team2.join("、")}`;
}
