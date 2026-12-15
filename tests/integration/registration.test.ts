import { beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";

vi.mock("@/db", async () => {
  const { createTestDb } = await import("./db");
  return { db: (await createTestDb()).db };
});
vi.mock("@/auth", () => ({ auth: async () => null }));

const { db } = await import("@/db");
const schema = await import("@/db/schema");
const reg = await import("@/lib/server/registrations");
const { ensureSessions, setSessionFee, syncScheduleToSessions } = await import("@/lib/server/sessions");
const { setFixedMembers } = await import("@/lib/server/groups");
const { addMember, makeGroup, makeSchedule, makeSession, makeUser } = await import("./fixtures");
const { fromTaipei } = await import("@/lib/time");

async function statuses(sessionId: string) {
  const rows = await db
    .select({ userId: schema.registrations.userId, status: schema.registrations.status })
    .from(schema.registrations)
    .where(eq(schema.registrations.sessionId, sessionId));
  return Object.fromEntries(rows.map((r) => [r.userId, r.status]));
}

async function notificationsOf(userId: string) {
  return db.select().from(schema.notifications).where(eq(schema.notifications.userId, userId));
}

let owner: Awaited<ReturnType<typeof makeUser>>;
let ctx: Awaited<ReturnType<typeof makeGroup>>;

beforeEach(async () => {
  owner = await makeUser({ nickname: "團主" });
  ctx = await makeGroup(owner.id);
});

describe("報名與候補", () => {
  it("額滿後排候補，報名過的人自動成為外部成員", async () => {
    const s = await makeSession(ctx.group.id, ctx.venue.id, { capacity: 2 });
    const [a, b, c] = await Promise.all([makeUser(), makeUser(), makeUser()]);
    expect(await reg.register(s.id, a.id)).toBe("confirmed");
    expect(await reg.register(s.id, b.id)).toBe("confirmed");
    expect(await reg.register(s.id, c.id)).toBe("waitlisted");
    await expect(reg.register(s.id, a.id)).rejects.toThrow("已經報名");

    const m = await db.query.groupMembers.findFirst({ where: and(eq(schema.groupMembers.groupId, ctx.group.id), eq(schema.groupMembers.userId, c.id)) });
    expect(m?.role).toBe("external");
    expect((await notificationsOf(c.id)).map((n) => n.type)).toEqual(["registered"]);
  });

  it("沒填完基本資料不能報名", async () => {
    const s = await makeSession(ctx.group.id, ctx.venue.id);
    const u = await makeUser({ complete: false });
    await expect(reg.register(s.id, u.id)).rejects.toThrow("PROFILE_INCOMPLETE");
  });

  it("取消後自動遞補第一位候補並通知", async () => {
    const s = await makeSession(ctx.group.id, ctx.venue.id, { capacity: 1 });
    const [a, b, c] = await Promise.all([makeUser(), makeUser(), makeUser()]);
    await reg.register(s.id, a.id);
    await reg.register(s.id, b.id);
    await reg.register(s.id, c.id);
    await reg.cancelRegistration(s.id, a.id);
    const st = await statuses(s.id);
    expect(st[a.id]).toBe("cancelled");
    expect(st[b.id]).toBe("confirmed");
    expect(st[c.id]).toBe("waitlisted");
    expect((await notificationsOf(b.id)).some((n) => n.type === "waitlist_promoted")).toBe(true);
  });

  it("手動遞補模式：取消後不自動轉正，幹部手動轉正", async () => {
    const s = await makeSession(ctx.group.id, ctx.venue.id, { capacity: 1, waitlistMode: "manual" });
    const [a, b] = await Promise.all([makeUser(), makeUser()]);
    await reg.register(s.id, a.id);
    await reg.register(s.id, b.id);
    await reg.cancelRegistration(s.id, a.id);
    expect((await statuses(s.id))[b.id]).toBe("waitlisted");

    const bReg = await db.query.registrations.findFirst({ where: and(eq(schema.registrations.sessionId, s.id), eq(schema.registrations.userId, b.id)) });
    await expect(reg.manualPromote(s.id, bReg!.id, b.id)).rejects.toThrow("沒有權限");
    await reg.manualPromote(s.id, bReg!.id, owner.id);
    expect((await statuses(s.id))[b.id]).toBe("confirmed");
  });

  it("截止後取消會被標記", async () => {
    const s = await makeSession(ctx.group.id, ctx.venue.id, { cancelDeadlineAt: new Date(Date.now() - 1000) });
    const a = await makeUser();
    await reg.register(s.id, a.id);
    await reg.cancelRegistration(s.id, a.id);
    const r = await db.query.registrations.findFirst({ where: eq(schema.registrations.userId, a.id) });
    expect(r?.cancelledLate).toBe(true);
  });

  it("取消後可以重新報名，排到最後", async () => {
    const s = await makeSession(ctx.group.id, ctx.venue.id, { capacity: 1 });
    const [a, b] = await Promise.all([makeUser(), makeUser()]);
    await reg.register(s.id, a.id);
    await reg.register(s.id, b.id);
    await reg.cancelRegistration(s.id, a.id);
    expect(await reg.register(s.id, a.id)).toBe("waitlisted");
  });

  it("程度不符需幹部核准；核准後依名額排入", async () => {
    const s = await makeSession(ctx.group.id, ctx.venue.id, { levelMin: 10 });
    const staff = await makeUser();
    await addMember(ctx.group.id, staff.id, "staff", ["approve_level"]);
    const weak = await makeUser({ level: 5 });
    expect(await reg.register(s.id, weak.id)).toBe("pending_approval");
    expect((await notificationsOf(staff.id)).some((n) => n.type === "level_approval")).toBe(true);

    const r = await db.query.registrations.findFirst({ where: eq(schema.registrations.userId, weak.id) });
    await reg.decideLevelApproval(s.id, r!.id, true, staff.id);
    expect((await statuses(s.id))[weak.id]).toBe("confirmed");
  });

  it("團內等級優先於自評等級", async () => {
    const s = await makeSession(ctx.group.id, ctx.venue.id, { levelMin: 10 });
    const u = await makeUser({ level: 5 });
    const m = await addMember(ctx.group.id, u.id, "member");
    await db.update(schema.groupMembers).set({ groupLevel: 11 }).where(eq(schema.groupMembers.id, m.id));
    expect(await reg.register(s.id, u.id)).toBe("confirmed");
  });

  it("不公開的團：非成員不能報名", async () => {
    const priv = await makeGroup(owner.id, { visibility: "private" });
    const s = await makeSession(priv.group.id, priv.venue.id);
    const u = await makeUser();
    await expect(reg.register(s.id, u.id)).rejects.toThrow("不公開");
    await addMember(priv.group.id, u.id, "member");
    expect(await reg.register(s.id, u.id)).toBe("confirmed");
  });

  it("分批報名：外部要等到自己的開放時間", async () => {
    const s = await makeSession(ctx.group.id, ctx.venue.id, {
      registrationOpensAt: new Date(Date.now() - 60_000),
      batchOffsets: { staff: 0, member: 0, external: 24 * 60 },
    });
    const member = await makeUser();
    await addMember(ctx.group.id, member.id, "member");
    const outsider = await makeUser();
    expect(await reg.register(s.id, member.id)).toBe("confirmed");
    await expect(reg.register(s.id, outsider.id)).rejects.toThrow("開放");
  });

  it("人數調高自動遞補；需要權限", async () => {
    const s = await makeSession(ctx.group.id, ctx.venue.id, { capacity: 1 });
    const [a, b] = await Promise.all([makeUser(), makeUser()]);
    await reg.register(s.id, a.id);
    await reg.register(s.id, b.id);
    await expect(reg.adjustSession(s.id, a.id, { courts: 2, capacity: 2 })).rejects.toThrow("沒有權限");
    await reg.adjustSession(s.id, owner.id, { courts: 3, capacity: 2 });
    expect((await statuses(s.id))[b.id]).toBe("confirmed");
    const after = await db.query.sessions.findFirst({ where: eq(schema.sessions.id, s.id) });
    expect(after?.customized).toBe(true);
  });

  it("取消場次通知所有報名者", async () => {
    const s = await makeSession(ctx.group.id, ctx.venue.id);
    const a = await makeUser();
    await reg.register(s.id, a.id);
    await reg.cancelSession(s.id, owner.id);
    expect((await notificationsOf(a.id)).some((n) => n.type === "session_changed")).toBe(true);
    await expect(reg.register(s.id, (await makeUser()).id)).rejects.toThrow("結束或取消");
  });
});

describe("固定時段與固定成員", () => {
  it("產生未來 4 週場次、固定成員自動佔位；重複執行不會重複產生", async () => {
    const sched = await makeSchedule(ctx.group.id, ctx.venue.id, { feeAmount: 300 });
    const fixed = await makeUser();
    await addMember(ctx.group.id, fixed.id, "member");
    await db.insert(schema.fixedMembers).values({ scheduleId: sched.id, userId: fixed.id });

    const now = fromTaipei(2030, 1, 1, 10, 0); // 週二
    await ensureSessions({ scheduleId: sched.id, now });
    await ensureSessions({ scheduleId: sched.id, now });
    const list = await db.select().from(schema.sessions).where(eq(schema.sessions.scheduleId, sched.id));
    expect(list).toHaveLength(4);
    expect(list.every((s) => s.feeAmount === 300)).toBe(true);
    for (const s of list) expect((await statuses(s.id))[fixed.id]).toBe("confirmed");
  });

  it("固定成員請假釋出名額給候補，取消請假時沒名額就排候補", async () => {
    const sched = await makeSchedule(ctx.group.id, ctx.venue.id, { capacity: 1 });
    const fixed = await makeUser();
    await addMember(ctx.group.id, fixed.id, "member");
    await db.insert(schema.fixedMembers).values({ scheduleId: sched.id, userId: fixed.id });
    await ensureSessions({ scheduleId: sched.id });
    const [s] = await db.select().from(schema.sessions).where(eq(schema.sessions.scheduleId, sched.id)).limit(1);

    const other = await makeUser();
    expect(await reg.register(s.id, other.id)).toBe("waitlisted");
    await reg.takeLeave(s.id, fixed.id);
    let st = await statuses(s.id);
    expect(st[fixed.id]).toBe("on_leave");
    expect(st[other.id]).toBe("confirmed");
    await reg.cancelLeave(s.id, fixed.id);
    st = await statuses(s.id);
    expect(st[fixed.id]).toBe("waitlisted");
  });

  it("修改固定時段只影響尚未開放報名的場次", async () => {
    const now = new Date();
    // 開放時間設在每週日 21:00；第 1 週已開放（假設），其他還沒
    const sched = await makeSchedule(ctx.group.id, ctx.venue.id, { openWeekday: 6, openTime: "09:00", capacity: 4 });
    await ensureSessions({ scheduleId: sched.id, now });
    const before = await db.select().from(schema.sessions).where(eq(schema.sessions.scheduleId, sched.id));
    // 把第一場標成已開放
    const first = before.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
    await db.update(schema.sessions).set({ registrationOpensAt: new Date(now.getTime() - 1000) }).where(eq(schema.sessions.id, first.id));

    await db.update(schema.schedules).set({ capacity: 10 }).where(eq(schema.schedules.id, sched.id));
    await syncScheduleToSessions(sched.id, now);
    const after = await db.select().from(schema.sessions).where(eq(schema.sessions.scheduleId, sched.id));
    for (const s of after) expect(s.capacity).toBe(s.id === first.id ? 4 : 10);
  });

  it("改固定時段的收費會同步到所有還沒開始的場次，單場改過收費的不動，可改回", async () => {
    const now = new Date();
    const sched = await makeSchedule(ctx.group.id, ctx.venue.id, { openWeekday: 6, openTime: "09:00", feeType: "flat", feeAmount: 200 });
    await ensureSessions({ scheduleId: sched.id, now });
    const list = (await db.select().from(schema.sessions).where(eq(schema.sessions.scheduleId, sched.id))).sort(
      (a, b) => a.startsAt.getTime() - b.startsAt.getTime(),
    );
    const [opened, custom, , past] = [list[0], list[1], list[2], list[3]];
    // 第一場已開放報名、單場調整過人數：收費仍要跟著改
    await db.update(schema.sessions).set({ registrationOpensAt: new Date(now.getTime() - 1000), customized: true }).where(eq(schema.sessions.id, opened.id));
    // 第二場單場改過收費
    await setSessionFee(custom.id, { feeType: "by_sex", feeAmount: null, feeMale: 300, feeFemale: 250, feeCourt: null, feeShuttle: null, shuttleCount: null, shuttleGrade: null, feeNote: null });
    // 第四場假裝已經開始
    await db.update(schema.sessions).set({ startsAt: new Date(now.getTime() - 60_000) }).where(eq(schema.sessions.id, past.id));

    await db.update(schema.schedules).set({ feeType: "split", feeAmount: null, feeCourt: 1200, feeShuttle: 600 }).where(eq(schema.schedules.id, sched.id));
    await syncScheduleToSessions(sched.id, now);
    const after = new Map((await db.select().from(schema.sessions).where(eq(schema.sessions.scheduleId, sched.id))).map((s) => [s.id, s]));
    expect(after.get(opened.id)).toMatchObject({ feeType: "split", feeCourt: 1200, feeShuttle: 600, feeAmount: null });
    expect(after.get(custom.id)).toMatchObject({ feeType: "by_sex", feeMale: 300, feeCustomized: true });
    expect(after.get(list[2].id)).toMatchObject({ feeType: "split", feeCourt: 1200 });
    expect(after.get(past.id)).toMatchObject({ feeType: "flat", feeAmount: 200 });

    await setSessionFee(custom.id, null);
    const reset = await db.query.sessions.findFirst({ where: eq(schema.sessions.id, custom.id) });
    expect(reset).toMatchObject({ feeType: "split", feeCourt: 1200, feeShuttle: 600, feeMale: null, feeCustomized: false });
  });

  it("改收費通知已報名的人，多場合併成一則；取消報名的人不通知", async () => {
    const now = new Date();
    const sched = await makeSchedule(ctx.group.id, ctx.venue.id, { feeType: "flat", feeAmount: 200 });
    await ensureSessions({ scheduleId: sched.id, now });
    const list = (await db.select().from(schema.sessions).where(eq(schema.sessions.scheduleId, sched.id))).sort(
      (a, b) => a.startsAt.getTime() - b.startsAt.getTime(),
    );
    const a = await makeUser({ nickname: "甲" });
    const b = await makeUser({ nickname: "乙" });
    await db.insert(schema.registrations).values([
      { sessionId: list[0].id, userId: a.id, status: "confirmed" },
      { sessionId: list[1].id, userId: a.id, status: "waitlisted" },
      { sessionId: list[0].id, userId: b.id, status: "cancelled" },
    ]);
    await db.update(schema.schedules).set({ feeAmount: 250 }).where(eq(schema.schedules.id, sched.id));
    await syncScheduleToSessions(sched.id, now);
    const na = (await notificationsOf(a.id)).filter((n) => n.title.startsWith("收費變更"));
    expect(na).toHaveLength(1);
    expect(na[0].body).toContain("臨打 $250");
    expect(na[0].body).toContain("、");
    expect(await notificationsOf(b.id)).toHaveLength(0);

    // 收費沒變不通知
    await syncScheduleToSessions(sched.id, now);
    expect((await notificationsOf(a.id)).filter((n) => n.title.startsWith("收費變更"))).toHaveLength(1);

    // 單場改收費也通知
    await setSessionFee(list[0].id, { feeType: "flat", feeAmount: 400, feeMale: null, feeFemale: null, feeCourt: null, feeShuttle: null, shuttleCount: null, shuttleGrade: null, feeNote: null });
    const latest = (await notificationsOf(a.id)).filter((n) => n.title.startsWith("收費變更"));
    expect(latest).toHaveLength(2);
    expect(latest.some((n) => n.body?.includes("臨打 $400"))).toBe(true);
  });

  it("收費管理批次設定固定成員：新加的人佔位或改標固定，拿掉的人保留報名", async () => {
    const sched = await makeSchedule(ctx.group.id, ctx.venue.id, { capacity: 4 });
    const [a, b, c] = await Promise.all([makeUser(), makeUser(), makeUser()]);
    for (const u of [a, b, c]) await addMember(ctx.group.id, u.id, "member");
    await ensureSessions({ scheduleId: sched.id });
    const [s] = await db.select().from(schema.sessions).where(eq(schema.sessions.scheduleId, sched.id)).limit(1);
    // c 先自己報名
    expect(await reg.register(s.id, c.id)).toBe("confirmed");

    expect(await setFixedMembers(sched.id, [a.id, b.id, c.id])).toEqual({ added: 3, removed: 0 });
    const regs = await db.select().from(schema.registrations).where(eq(schema.registrations.sessionId, s.id));
    expect(regs.filter((r) => r.isFixed).map((r) => r.userId).sort()).toEqual([a.id, b.id, c.id].sort());
    expect(regs).toHaveLength(3); // c 沒有重複佔位

    expect(await setFixedMembers(sched.id, [a.id])).toEqual({ added: 0, removed: 2 });
    const after = await db.select().from(schema.registrations).where(eq(schema.registrations.sessionId, s.id));
    expect(after.filter((r) => r.isFixed).map((r) => r.userId)).toEqual([a.id]);
    expect(after.filter((r) => r.status === "confirmed")).toHaveLength(3); // 拿掉固定不會取消報名
  });
});
