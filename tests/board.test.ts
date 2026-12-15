import { describe, expect, it } from "vitest";
import { suggestGroup, type PoolPlayer } from "@/lib/board/suggest";
import { announcement, autoStartCandidate, deriveBoard, type BoardMatch, type BoardPlayer, courtLabel, courtLayoutOptions, describeStatus, normalizeCourtCols, normalizeCourtNames } from "@/lib/board/state";

const p = (id: string, level: number | null, waitingSince: number, gamesPlayed = 0): PoolPlayer => ({ id, level, waitingSince, gamesPlayed });
const flat = (s: { team1: string[]; team2: string[] } | null) => (s ? [...s.team1, ...s.team2].sort() : null);

describe("suggestGroup", () => {
  it("returns null when pool is too small", () => {
    expect(suggestGroup([p("a", 5, 1), p("b", 5, 2), p("c", 5, 3)], { format: "doubles", mode: "similar" })).toBeNull();
    expect(suggestGroup([p("a", 5, 1)], { format: "singles", mode: "similar" })).toBeNull();
  });

  it("always includes the longest-waiting player", () => {
    const pool = [p("x", 15, 5), p("a", 3, 1), p("y", 15, 6), p("z", 15, 7), p("w", 15, 8)];
    const s = suggestGroup(pool, { format: "doubles", mode: "similar" });
    expect(flat(s)).toContain("a");
  });

  it("takes the first four when everyone is similar", () => {
    const pool = ["a", "b", "c", "d", "e", "f"].map((id, i) => p(id, 8, i));
    expect(flat(suggestGroup(pool, { format: "doubles", mode: "similar" }))).toEqual(["a", "b", "c", "d"]);
  });

  it("same-level mode skips a far outlier for a close-ranked similar player", () => {
    const pool = [p("a", 8, 0), p("b", 8, 1), p("c", 8, 2), p("x", 17, 3), p("d", 8, 4)];
    expect(flat(suggestGroup(pool, { format: "doubles", mode: "similar" }))).toEqual(["a", "b", "c", "d"]);
  });

  it("balanced mode pairs strong with weak", () => {
    const pool = [p("s1", 14, 0), p("s2", 14, 1), p("w1", 4, 2), p("w2", 4, 3)];
    const s = suggestGroup(pool, { format: "doubles", mode: "balanced" })!;
    for (const team of [s.team1, s.team2]) expect(team.sort()).toEqual(expect.arrayContaining([expect.stringMatching(/^s/), expect.stringMatching(/^w/)]));
  });

  it("avoids repeating partners", () => {
    const pool = [p("a", 8, 0), p("b", 8, 1), p("c", 8, 2), p("d", 8, 3)];
    const past = [{ team1: ["a", "b"], team2: ["c", "d"] }, { team1: ["a", "c"], team2: ["b", "d"] }];
    const s = suggestGroup(pool, { format: "doubles", mode: "similar", past })!;
    const teamOfA = s.team1.includes("a") ? s.team1 : s.team2;
    expect(teamOfA.sort()).toEqual(["a", "d"]);
  });

  it("singles picks two", () => {
    const s = suggestGroup([p("a", 8, 0), p("b", 8, 1), p("c", 8, 2)], { format: "singles", mode: "similar" })!;
    expect(s.team1).toHaveLength(1);
    expect(s.team2).toHaveLength(1);
    expect(flat(s)).toEqual(["a", "b"]);
  });

  it("treats unknown level as pool average", () => {
    const s = suggestGroup([p("a", null, 0), p("b", 8, 1), p("c", 8, 2), p("d", 8, 3)], { format: "doubles", mode: "similar" });
    expect(flat(s)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("board state", () => {
  const players: BoardPlayer[] = ["a", "b", "c", "d", "e", "f", "g"].map((id, i) => ({
    id,
    name: id.toUpperCase(),
    level: 8,
    state: "active",
    waitingSince: i,
    userId: null,
  }));
  players[5].state = "resting";
  players[6].state = "left";
  const m = (id: string, status: BoardMatch["status"], ids: string[], extra: Partial<BoardMatch> = {}): BoardMatch => ({
    id,
    status,
    format: "doubles",
    court: null,
    queueOrder: null,
    startedAt: null,
    autoStarted: false,
    scoreA: null,
    scoreB: null,
    players: ids.map((pid, i) => ({ playerId: pid, team: i < 2 ? 1 : 2, slot: i % 2 })),
    ...extra,
  });

  it("derives zones, statuses and games played", () => {
    const matches = [
      m("f1", "finished", ["a", "b", "c", "d"], { court: 1 }),
      m("p1", "playing", ["a", "b", "c", "d"], { court: 2 }),
      m("q1", "planned", ["e"], { queueOrder: 1 }),
    ];
    const v = deriveBoard(2, players, matches);
    expect(v.courts[0]).toBeNull();
    expect(v.courts[1]?.id).toBe("p1");
    expect(v.status.get("a")).toEqual({ kind: "playing", court: 2 });
    expect(v.status.get("e")).toEqual({ kind: "planned", group: 1 });
    expect(v.status.get("f")).toEqual({ kind: "resting" });
    expect(v.status.get("g")).toEqual({ kind: "left" });
    expect(v.pool).toEqual([]);
    expect(v.gamesPlayed.get("a")).toBe(1);
    expect(v.gamesPlayed.get("e")).toBe(0);
  });

  it("auto-starts the first planned group only when full and free", () => {
    const full = deriveBoard(2, players, [m("p1", "playing", ["a", "b", "c", "d"], { court: 1 }), m("q1", "planned", ["e", "f", "g", "b"], { queueOrder: 1 })]);
    expect(autoStartCandidate(full)).toBeNull(); // b 還在 1 號場
    const ok = deriveBoard(2, players, [m("q1", "planned", ["a", "b", "c", "d"], { queueOrder: 1 })]);
    expect(autoStartCandidate(ok)).toEqual({ matchId: "q1", court: 1 });
    const partial = deriveBoard(2, players, [m("q1", "planned", ["a", "b"], { queueOrder: 1 })]);
    expect(autoStartCandidate(partial)).toBeNull();
  });

  it("announcement text", () => {
    expect(announcement(2, ["小明", "阿華"], ["小美", "大雄"])).toBe("2 號場：小明、阿華，對小美、大雄");
  });
});

import { boardOpSchema } from "@/lib/board/op-schema";

describe("board op validation", () => {
  it("accepts valid ops and rejects bad ids", () => {
    const id = "6cc8b659-7efb-41bb-a49a-ce8573baea8f";
    expect(boardOpSchema.safeParse({ op: "checkIn", userId: id }).success).toBe(true);
    expect(boardOpSchema.safeParse({ op: "move", playerId: id, to: { kind: "slot", matchId: id, team: 2, slot: 1 } }).success).toBe(true);
    expect(boardOpSchema.safeParse({ op: "checkIn", userId: `${id} ${id}` }).success).toBe(false);
    expect(boardOpSchema.safeParse({ op: "finish", matchId: id, scoreA: -1 }).success).toBe(false);
    expect(boardOpSchema.safeParse({ op: "dropTable" }).success).toBe(false);
  });
});

import { canRemovePlayer, checkInOpensAt, moveCourtInOrder, normalizeCourtOrder } from "@/lib/board/state";

describe("court layout order", () => {
  it("defaults to 1..n and repairs bad saved orders", () => {
    expect(normalizeCourtOrder(null, 3)).toEqual([1, 2, 3]);
    expect(normalizeCourtOrder([3, 1, 2], 3)).toEqual([3, 1, 2]);
    expect(normalizeCourtOrder([4, 2, 2, 1], 3)).toEqual([2, 1, 3]); // 4 號場沒了、2 重複、3 補在後面
    expect(normalizeCourtOrder([2, 1], 4)).toEqual([2, 1, 3, 4]);
  });
  it("moves a court card to another card's position", () => {
    expect(moveCourtInOrder([1, 2, 3, 4], 4, 1)).toEqual([4, 1, 2, 3]);
    expect(moveCourtInOrder([1, 2, 3, 4], 1, 3)).toEqual([2, 3, 1, 4]);
    expect(moveCourtInOrder([1, 2, 3], 2, 2)).toEqual([1, 2, 3]);
  });
});

describe("check-in window and removal", () => {
  it("opens N minutes before start, or anytime", () => {
    expect(checkInOpensAt(10 * 3_600_000, 60)).toBe(9 * 3_600_000);
    expect(checkInOpensAt(10 * 3_600_000, null)).toBeNull();
  });
  it("only players without played matches can be removed", () => {
    const m = (status: "planned" | "playing" | "finished", ids: string[]) => ({
      id: status, status, format: "doubles" as const, court: 1, queueOrder: 1, startedAt: null, autoStarted: false, scoreA: null, scoreB: null,
      players: ids.map((playerId, i) => ({ playerId, team: (i < 2 ? 1 : 2) as 1 | 2, slot: i % 2 })),
    });
    const matches = [m("planned", ["a"]), m("playing", ["b"]), m("finished", ["c"])];
    expect(canRemovePlayer(matches, "a")).toBe(true);
    expect(canRemovePlayer(matches, "b")).toBe(false);
    expect(canRemovePlayer(matches, "c")).toBe(false);
    expect(canRemovePlayer(matches, "z")).toBe(true);
  });
});

describe("場地排法", () => {
  it("只列出會讓排數變少的每排面數", () => {
    expect(courtLayoutOptions(4)).toEqual([
      { cols: 1, rows: 4 },
      { cols: 2, rows: 2 },
      { cols: 3, rows: 2 },
      { cols: 4, rows: 1 },
    ].filter((o, i, a) => i === 0 || a[i - 1].rows !== o.rows));
    expect(courtLayoutOptions(6).map((o) => `${o.rows}×${o.cols}`)).toEqual(["6×1", "3×2", "2×3", "1×6"]);
    expect(courtLayoutOptions(9).map((o) => `${o.rows}×${o.cols}`)).toEqual(["9×1", "5×2", "3×3", "2×5"]);
    expect(courtLayoutOptions(1)).toEqual([{ cols: 1, rows: 1 }]);
  });

  it("不合法的每排面數改成自動或夾在範圍內", () => {
    expect(normalizeCourtCols(null, 4)).toBeNull();
    expect(normalizeCourtCols(0, 4)).toBeNull();
    expect(normalizeCourtCols(3, 2)).toBe(2);
    expect(normalizeCourtCols(9, 12)).toBe(6);
    expect(normalizeCourtCols(2, 4)).toBe(2);
  });
});

describe("場地名稱", () => {
  it("沒填用場號，數字加「號場」，已經有「場」字不重複，其他加「場」", () => {
    expect(courtLabel(2)).toBe("2 號場");
    expect(courtLabel(2, ["", "  "])).toBe("2 號場");
    expect(courtLabel(1, ["7"])).toBe("7 號場");
    expect(courtLabel(1, ["A"])).toBe("A 場");
    expect(courtLabel(1, ["中間場"])).toBe("中間場");
    expect(describeStatus({ kind: "playing", court: 2 }, ["5", "6"])).toBe("在場上・6 號場");
  });

  it("整理成剛好場數個，全空回傳 null", () => {
    expect(normalizeCourtNames([" A ", "B", "C"], 2)).toEqual(["A", "B"]);
    expect(normalizeCourtNames(["A"], 3)).toEqual(["A", "", ""]);
    expect(normalizeCourtNames(["", " "], 2)).toBeNull();
    expect(normalizeCourtNames(null, 2)).toBeNull();
    expect(normalizeCourtNames(["很長很長很長很長很長很長"], 1)).toEqual(["很長很長很長很長很長"]);
  });
});
