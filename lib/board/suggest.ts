// 排點建議：從名牌池挑出一整組。
// 優先順序：等最久、打最少場的人先上 → 符合選定模式 → 避免重複搭檔或對手。

export type Format = "doubles" | "singles";
export type Mode = "similar" | "balanced";

export interface PoolPlayer {
  id: string;
  level: number | null;
  waitingSince: number; // ms timestamp
  gamesPlayed: number;
}

export interface PastMatch {
  team1: string[];
  team2: string[];
}

export interface Suggestion {
  team1: string[];
  team2: string[];
}

export function teamSize(format: Format): number {
  return format === "doubles" ? 2 : 1;
}

/** 名牌池排序：等最久的在前，同時間打最少場的在前 */
export function poolOrder(a: PoolPlayer, b: PoolPlayer): number {
  return a.waitingSince - b.waitingSince || a.gamesPlayed - b.gamesPlayed || a.id.localeCompare(b.id);
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function history(past: readonly PastMatch[]) {
  const partners = new Map<string, number>();
  const opponents = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const m of past) {
    for (const team of [m.team1, m.team2])
      for (let i = 0; i < team.length; i++) for (let j = i + 1; j < team.length; j++) bump(partners, pairKey(team[i], team[j]));
    for (const a of m.team1) for (const b of m.team2) bump(opponents, pairKey(a, b));
  }
  return { partners, opponents };
}

function combinations<T>(items: readonly T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (items.length < k) return [];
  const [head, ...rest] = items;
  return [...combinations(rest, k - 1).map((c) => [head, ...c]), ...combinations(rest, k)];
}

/** 4 人分兩隊的 3 種分法；2 人只有 1 種 */
function splits<T>(group: readonly T[]): [T[], T[]][] {
  if (group.length === 2) return [[[group[0]], [group[1]]]];
  const [a, b, c, d] = group;
  return [
    [[a, b], [c, d]],
    [[a, c], [b, d]],
    [[a, d], [b, c]],
  ];
}

const W_PRIORITY = 10; // 每差一個排隊順位
const W_MODE = 3; // 每差一級
const W_PARTNER = 4; // 每次重複搭檔
const W_OPPONENT = 1; // 每次重複對手

/**
 * 從名牌池建議一組。名牌池第一位（等最久）一定入選，
 * 其餘從前面幾位裡挑出最符合模式、最少重複的組合。
 * 人數不足回傳 null。
 */
export function suggestGroup(
  pool: readonly PoolPlayer[],
  opts: { format: Format; mode: Mode; past?: readonly PastMatch[]; window?: number },
): Suggestion | null {
  const size = teamSize(opts.format) * 2;
  if (pool.length < size) return null;
  const sorted = [...pool].sort(poolOrder);
  const windowSize = Math.min(sorted.length, opts.window ?? size + 3);
  const candidates = sorted.slice(0, windowSize);
  const rank = new Map(candidates.map((p, i) => [p.id, i]));

  const known = candidates.map((p) => p.level).filter((l): l is number => l != null);
  const fallback = known.length ? known.reduce((s, l) => s + l, 0) / known.length : 0;
  const lv = (p: PoolPlayer) => p.level ?? fallback;
  const { partners, opponents } = history(opts.past ?? []);

  const [anchor, ...others] = candidates;
  let best: { cost: number; s: Suggestion } | null = null;

  for (const combo of combinations(others, size - 1)) {
    const group = [anchor, ...combo];
    const priorityCost = group.reduce((s, p) => s + rank.get(p.id)!, 0);
    const levels = group.map(lv);
    const spread = Math.max(...levels) - Math.min(...levels);

    for (const [t1, t2] of splits(group)) {
      const sum1 = t1.reduce((s, p) => s + lv(p), 0);
      const sum2 = t2.reduce((s, p) => s + lv(p), 0);
      const teamDiff = Math.abs(sum1 - sum2);
      // 同程度：四人程度接近，兩隊也盡量平均；平衡：強弱混搭，只看兩隊總和
      const modeCost = opts.mode === "similar" ? spread + teamDiff * 0.5 : teamDiff;

      let repeatCost = 0;
      for (const team of [t1, t2])
        if (team.length === 2) repeatCost += W_PARTNER * (partners.get(pairKey(team[0].id, team[1].id)) ?? 0);
      for (const a of t1) for (const b of t2) repeatCost += W_OPPONENT * (opponents.get(pairKey(a.id, b.id)) ?? 0);

      const cost = W_PRIORITY * priorityCost + W_MODE * modeCost + repeatCost;
      if (!best || cost < best.cost - 1e-9)
        best = { cost, s: { team1: t1.map((p) => p.id), team2: t2.map((p) => p.id) } };
    }
  }
  return best?.s ?? null;
}
