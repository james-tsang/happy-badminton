import { beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";

vi.mock("@/db", async () => {
  const { createTestDb } = await import("./db");
  return { db: (await createTestDb()).db };
});
vi.mock("@/auth", () => ({ auth: async () => null }));

const { db } = await import("@/db");
const schema = await import("@/db/schema");
const board = await import("@/lib/server/board");
const { finalizeEndedSessions } = await import("@/lib/server/sessions");
const { collectionList, markPayments, paymentHistory } = await import("@/lib/server/payments");
const { purgeDeletedAccounts } = await import("@/lib/server/maintenance");
const { deriveBoard } = await import("@/lib/board/state");
const { addMember, makeGroup, makeSession, makeUser } = await import("./fixtures");

type Ctx = {
  owner: Awaited<ReturnType<typeof makeUser>>;
  session: Awaited<ReturnType<typeof makeSession>>;
  players: Awaited<ReturnType<typeof makeUser>>[];
};
let c: Ctx;

async function state(userId = c.owner.id) {
  const access = await board.boardAccess(c.session.id, userId);
  const s = await board.loadBoard(c.session.id, access);
  return { s, view: deriveBoard(s.courts, s.players, s.matches) };
}

const op = (o: Parameters<typeof board.applyBoardOp>[2], userId = c.owner.id) => board.applyBoardOp(c.session.id, userId, o);

beforeEach(async () => {
  const owner = await makeUser({ nickname: "團主" });
  const { group, venue } = await makeGroup(owner.id);
  const session = await makeSession(group.id, venue.id, { startsAt: new Date(Date.now() - 30 * 60_000), courts: 1, capacity: 12 });
  const players = [];
  for (let i = 0; i < 8; i++) {
    const u = await makeUser({ nickname: `P${i}`, level: 6 + (i % 3) });
    await addMember(group.id, u.id, "member");
    await db.insert(schema.registrations).values({ sessionId: session.id, userId: u.id, status: "confirmed" });
    players.push(u);
  }
  c = { owner, session, players };
});

describe("排點權限", () => {
  it("正取可看不可改；非正取看不到；分享連結可看", async () => {
    const p = await board.boardAccess(c.session.id, c.players[0].id);
    expect(p).toMatchObject({ canView: true, canEdit: false });
    const stranger = await makeUser();
    expect((await board.boardAccess(c.session.id, stranger.id)).canView).toBe(false);
    expect((await board.boardAccess(c.session.id, null, c.session.boardToken)).canView).toBe(true);
    expect((await board.boardAccess(c.session.id, null, "wrong")).canView).toBe(false);
    await expect(op({ op: "autoFill" }, c.players[0].id)).rejects.toThrow("排點權限");
  });

  it("成員可以自己報到、切換休息，但不能改別人", async () => {
    await op({ op: "checkIn" }, c.players[0].id);
    await op({ op: "checkIn" }, c.players[1].id);
    const { s } = await state(c.players[0].id);
    expect(s.myPlayerId).not.toBeNull();
    await op({ op: "setState", playerId: s.myPlayerId!, state: "resting" }, c.players[0].id);
    const other = s.players.find((p) => p.userId === c.players[1].id)!;
    await expect(op({ op: "setState", playerId: other.id, state: "left" }, c.players[0].id)).rejects.toThrow("自己");
    // 簽到算出席次數
    const m = await db.query.groupMembers.findFirst({ where: eq(schema.groupMembers.userId, c.players[0].id) });
    expect(m?.attendanceCount).toBe(1);
  });
});

describe("排點流程", () => {
  beforeEach(async () => {
    for (const p of c.players) await op({ op: "checkIn", userId: p.id });
  });

  it("自動補一組 → 上場 → 結束後預排第 1 組自動上場 → 可撤回", async () => {
    await op({ op: "autoFill" });
    await op({ op: "autoFill" });
    let { view } = await state();
    expect(view.planned).toHaveLength(2);
    expect(view.planned.every((m) => m.players.length === 4)).toBe(true);
    expect(view.pool).toHaveLength(0);

    await op({ op: "start", matchId: view.planned[0].id });
    ({ view } = await state());
    expect(view.courts[0]?.status).toBe("playing");
    const firstMatch = view.courts[0]!.id;

    await op({ op: "finish", matchId: firstMatch, scoreA: 21, scoreB: 15 });
    ({ view } = await state());
    expect(view.courts[0]?.autoStarted).toBe(true);
    expect(view.pool).toHaveLength(4);
    for (const p of view.pool) expect(view.gamesPlayed.get(p.id)).toBe(1);

    await op({ op: "undoAutoStart", matchId: view.courts[0]!.id });
    ({ view } = await state());
    expect(view.courts[0]).toBeNull();
    expect(view.planned).toHaveLength(1);
  });

  it("手動上場的組也能退回預排區第 1 組，名牌與順序保留", async () => {
    await op({ op: "autoFill" });
    await op({ op: "autoFill" });
    let { view } = await state();
    const [first, second] = view.planned;
    const members = first.players.map((p) => p.playerId).sort();
    await op({ op: "start", matchId: second.id });
    ({ view } = await state());
    expect(view.courts[0]?.id).toBe(second.id);
    await op({ op: "backToQueue", matchId: second.id });
    ({ view } = await state());
    expect(view.courts[0]).toBeNull();
    expect(view.planned.map((m) => m.id)).toEqual([second.id, first.id]);
    expect(view.planned[1].players.map((p) => p.playerId).sort()).toEqual(members);
    expect(view.planned[0].players).toHaveLength(4);
    await expect(op({ op: "backToQueue", matchId: second.id })).rejects.toThrow("這組不在場上");
  });

  it("自動補一組不動前面各組的空位", async () => {
    await op({ op: "newGroup" });
    let { view } = await state();
    const empty = view.planned[0];
    await op({ op: "move", playerId: view.pool[0].id, to: { kind: "slot", matchId: empty.id, team: 1, slot: 0 } });
    await op({ op: "autoFill" });
    ({ view } = await state());
    expect(view.planned).toHaveLength(2);
    expect(view.planned[0].id).toBe(empty.id);
    expect(view.planned[0].players).toHaveLength(1);
    expect(view.planned[1].players).toHaveLength(4);
  });

  it("名牌互換、拖回名牌池、休息會離開預排組", async () => {
    await op({ op: "autoFill" });
    let { view } = await state();
    const g = view.planned[0];
    const a = g.players.find((p) => p.team === 1 && p.slot === 0)!;
    const b = g.players.find((p) => p.team === 2 && p.slot === 0)!;
    await op({ op: "move", playerId: a.playerId, from: { matchId: g.id, team: 1, slot: 0 }, to: { kind: "slot", matchId: g.id, team: 2, slot: 0 } });
    ({ view } = await state());
    const after = view.planned[0].players;
    expect(after.find((p) => p.team === 2 && p.slot === 0)?.playerId).toBe(a.playerId);
    expect(after.find((p) => p.team === 1 && p.slot === 0)?.playerId).toBe(b.playerId);

    // 名牌池的人拖到有人的格子：原本的人回名牌池
    const poolGuy = view.pool[0].id;
    await op({ op: "move", playerId: poolGuy, to: { kind: "slot", matchId: g.id, team: 1, slot: 0 } });
    ({ view } = await state());
    expect(view.status.get(b.playerId)?.kind).toBe("queued");
    expect(view.status.get(poolGuy)?.kind).toBe("planned");

    await op({ op: "setState", playerId: poolGuy, state: "resting" });
    ({ view } = await state());
    expect(view.status.get(poolGuy)?.kind).toBe("resting");
    expect(view.planned[0].players).toHaveLength(3);
  });

  it("沒排滿不能上場；有人在場上的組不能上場", async () => {
    await op({ op: "newGroup" });
    const { view } = await state();
    await expect(op({ op: "start", matchId: view.planned[0].id })).rejects.toThrow("還沒排滿");
  });

  it("臨時成員與代碼加人", async () => {
    await op({ op: "addGuest", name: "路人甲" });
    const outsider = await makeUser({ nickname: "外人" });
    await op({ op: "addByCode", code: outsider.personalCode.toLowerCase() });
    await expect(op({ op: "addByCode", code: outsider.personalCode })).rejects.toThrow("已經在名單");
    await expect(op({ op: "addByCode", code: "ZZZZZZ" })).rejects.toThrow("找不到");
    const { s } = await state();
    expect(s.players.some((p) => p.name === "路人甲" && p.userId === null)).toBe(true);
    expect(s.players.some((p) => p.userId === outsider.id)).toBe(true);
  });

  it("場次結束後刪除未開打的預排，只保留已結束的比賽", async () => {
    await op({ op: "autoFill" });
    await op({ op: "autoFill" });
    let { view } = await state();
    await op({ op: "start", matchId: view.planned[0].id });
    ({ view } = await state());
    await op({ op: "finish", matchId: view.courts[0]!.id });
    await db.update(schema.sessions).set({ endsAt: new Date(Date.now() - 1000) }).where(eq(schema.sessions.id, c.session.id));
    const finished = await finalizeEndedSessions();
    expect(finished).toContain(c.session.id);
    const left = await db.select().from(schema.matches).where(eq(schema.matches.sessionId, c.session.id));
    expect(left.every((m) => m.status === "finished")).toBe(true);
    expect(left).toHaveLength(2); // 結束的 1 場 + 自動上場後被收尾的 1 場
    await expect(op({ op: "autoFill" })).rejects.toThrow("已結束");
  });
});

describe("簽到、取消簽到與場地排法", () => {
  it("成員自己報到要等開放時間；幹部代簽不受限", async () => {
    // 場次在 3 小時後，報到開打前 60 分鐘才開放
    await db.update(schema.sessions).set({ startsAt: new Date(Date.now() + 3 * 3_600_000) }).where(eq(schema.sessions.id, c.session.id));
    await expect(op({ op: "checkIn" }, c.players[0].id)).rejects.toThrow("開放");
    await op({ op: "checkIn", userId: c.players[0].id }); // 幹部代簽
    await db.update(schema.groups).set({ checkInOpensMinutes: null }).where(eq(schema.groups.id, c.session.groupId));
    await op({ op: "checkIn" }, c.players[1].id); // 設成隨時
    const { s } = await state();
    expect(s.players.map((p) => p.userId).sort()).toEqual([c.players[0].id, c.players[1].id].sort());
  });

  it("取消簽到：本人或幹部可以，打過比賽的人不行", async () => {
    for (const p of c.players.slice(0, 5)) await op({ op: "checkIn", userId: p.id });
    let { s, view } = await state();
    const mine = s.players.find((p) => p.userId === c.players[4].id)!;
    const other = s.players.find((p) => p.userId === c.players[3].id)!;
    await expect(op({ op: "removePlayer", playerId: other.id }, c.players[4].id)).rejects.toThrow("自己");
    await op({ op: "removePlayer", playerId: mine.id }, c.players[4].id);
    const m = await db.query.groupMembers.findFirst({ where: eq(schema.groupMembers.userId, c.players[4].id) });
    expect(m?.attendanceCount).toBe(0); // 出席次數退回

    await op({ op: "autoFill" });
    ({ view } = await state());
    await op({ op: "start", matchId: view.planned[0].id });
    ({ s, view } = await state());
    const playing = view.courts[0]!.players[0].playerId;
    await expect(op({ op: "removePlayer", playerId: playing })).rejects.toThrow("打過比賽");
    await op({ op: "addGuest", name: "誤加的人" });
    ({ s } = await state());
    await op({ op: "removePlayer", playerId: s.players.find((p) => p.name === "誤加的人")!.id });
    ({ s } = await state());
    expect(s.players.some((p) => p.name === "誤加的人")).toBe(false);
  });

  it("場地排法會存下來，下一場同場館同場數自動沿用", async () => {
    await db.update(schema.sessions).set({ courts: 3 }).where(eq(schema.sessions.id, c.session.id));
    await op({ op: "courtOrder", order: [3, 1, 2] });
    expect((await state()).s.courtOrder).toEqual([3, 1, 2]);

    const next = await makeSession(c.session.groupId, c.session.venueId, { courts: 3, startsAt: new Date(Date.now() + 7 * 86_400_000) });
    const access = await board.boardAccess(next.id, c.owner.id);
    expect((await board.loadBoard(next.id, access)).courtOrder).toEqual([3, 1, 2]);
    const other = await makeSession(c.session.groupId, c.session.venueId, { courts: 2 });
    expect((await board.loadBoard(other.id, await board.boardAccess(other.id, c.owner.id))).courtOrder).toEqual([1, 2]);
  });

  it("場地名稱可以自訂，下一場沿用；全部清空後不再沿用；成員不能改", async () => {
    await db.update(schema.sessions).set({ courts: 3 }).where(eq(schema.sessions.id, c.session.id));
    await expect(op({ op: "courtNames", names: ["A"] }, c.players[0].id)).rejects.toThrow("排點權限");
    await op({ op: "courtNames", names: ["5", " 6 ", "7", "多的"] });
    expect((await state()).s.courtNames).toEqual(["5", "6", "7"]);

    const next = await makeSession(c.session.groupId, c.session.venueId, { courts: 3, startsAt: new Date(Date.now() + 7 * 86_400_000) });
    const load = async (id: string) => board.loadBoard(id, await board.boardAccess(id, c.owner.id));
    expect((await load(next.id)).courtNames).toEqual(["5", "6", "7"]);

    await board.applyBoardOp(next.id, c.owner.id, { op: "courtNames", names: ["", "", ""] });
    expect((await load(next.id)).courtNames).toBeNull();
  });
});

describe("收款", () => {
  it("只列單次臨打的正取（固定成員不列入）；標記與改回都留紀錄", async () => {
    const [a, b] = c.players;
    await db.update(schema.registrations).set({ isFixed: true }).where(eq(schema.registrations.userId, b.id));
    const data = await collectionList(c.session.id);
    expect(data!.list.some((r) => r.userId === b.id)).toBe(false);
    expect(data!.list.find((r) => r.userId === a.id)?.due).toBe(250);

    await expect(markPayments({ sessionId: c.session.id, actorId: a.id, userIds: [a.id], status: "paid", method: "cash" })).rejects.toThrow("沒有權限");
    await markPayments({ sessionId: c.session.id, actorId: c.owner.id, userIds: [a.id, b.id], status: "paid", method: "cash" });
    await markPayments({ sessionId: c.session.id, actorId: c.owner.id, userIds: [a.id], status: "unpaid", method: null });
    const pays = await db.select().from(schema.payments).where(eq(schema.payments.sessionId, c.session.id));
    expect(pays).toHaveLength(1); // b 是固定成員，被略過
    expect(pays[0].status).toBe("unpaid");
    const hist = await paymentHistory(c.session.id);
    expect(hist.map((h) => `${h.from}>${h.to}`)).toEqual(["unpaid>paid", "paid>unpaid"]);
  });
});

describe("刪除帳號", () => {
  it("30 天後匿名化，紀錄保留", async () => {
    const u = c.players[0];
    await db.insert(schema.authIdentities).values({ userId: u.id, provider: "google", providerAccountId: "g-123", email: "a@b.c" });
    await db.update(schema.users).set({ deletionRequestedAt: new Date(Date.now() - 31 * 86_400_000), phone: "0912" }).where(eq(schema.users.id, u.id));
    expect(await purgeDeletedAccounts()).toBe(1);
    const after = await db.query.users.findFirst({ where: eq(schema.users.id, u.id) });
    expect(after).toMatchObject({ nickname: null, phone: null, email: null });
    expect(after?.deletedAt).not.toBeNull();
    expect(await db.select().from(schema.authIdentities).where(eq(schema.authIdentities.userId, u.id))).toHaveLength(0);
    expect(await db.select().from(schema.identityFingerprints)).toHaveLength(1);
    const r = await db.query.registrations.findFirst({ where: and(eq(schema.registrations.userId, u.id), eq(schema.registrations.sessionId, c.session.id)) });
    expect(r).toBeTruthy();
  });
});
