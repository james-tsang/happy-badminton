import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { fixedMembers, groups, registrations, schedules, sessions, type Schedule, type Session } from "@/db/schema";
import { cancelDeadlineAt, describeFee, normalizeFee, registrationOpensAt, sessionFollowsSchedule, upcomingOccurrences, type Fee } from "@/lib/schedule";
import { fixedMemberSeats, placement, type Reg } from "@/lib/registration";
import { formatDate, fromTaipei, taipeiParts } from "@/lib/time";
import { notify } from "./notifications";

function snapshot(s: Schedule, startsAt: Date) {
  return {
    venueId: s.venueId,
    courts: s.courts,
    capacity: s.capacity,
    registrationOpensAt: registrationOpensAt(startsAt, s.openWeekday, s.openTime),
    batchOffsets: s.batchOffsets,
    cancelDeadlineAt: cancelDeadlineAt(startsAt, s.cancelDeadlineHours),
    waitlistMode: s.waitlistMode,
    // 每一場的費用在產生時記下；之後改固定時段的費用只同步到還沒開始、也沒單場改過收費的場次
    ...normalizeFee(s),
    levelMin: s.levelMin,
    levelMax: s.levelMax,
  };
}

export function newBoardToken() {
  return randomBytes(18).toString("base64url");
}

const feeKey = (f: Fee) => JSON.stringify(normalizeFee(f));

/**
 * 收費變了就通知該場還在名單上的人（正取、候補、待核准、請假）。
 * 同一個人有好幾場一起變，合併成一則通知。
 */
export async function notifyFeeChanges(before: Session[], now = new Date()) {
  if (!before.length) return;
  const after = new Map(
    (await db.select().from(sessions).where(inArray(sessions.id, before.map((b) => b.id)))).map((s) => [s.id, s]),
  );
  const changed = before
    .map((b) => ({ b, a: after.get(b.id) }))
    .filter((x): x is { b: Session; a: Session } => !!x.a && x.a.status === "scheduled" && x.a.startsAt > now && feeKey(x.a) !== feeKey(x.b))
    .map((x) => x.a)
    .sort((x, y) => x.startsAt.getTime() - y.startsAt.getTime());
  if (!changed.length) return;
  const group = await db.query.groups.findFirst({ where: eq(groups.id, changed[0].groupId) });
  const regs = await db
    .select({ sessionId: registrations.sessionId, userId: registrations.userId })
    .from(registrations)
    .where(and(inArray(registrations.sessionId, changed.map((c) => c.id)), ne(registrations.status, "cancelled")));
  const byUser = new Map<string, Session[]>();
  for (const r of regs) {
    if (!r.userId) continue;
    const list = byUser.get(r.userId) ?? [];
    list.push(changed.find((c) => c.id === r.sessionId)!);
    byUser.set(r.userId, list);
  }
  // 收費一樣的人一起發
  const batches = new Map<string, { userIds: string[]; list: Session[] }>();
  for (const [userId, list] of byUser) {
    list.sort((x, y) => x.startsAt.getTime() - y.startsAt.getTime());
    const key = list.map((l) => `${l.id}:${describeFee(l)}`).join("|");
    const b = batches.get(key) ?? { userIds: [], list };
    b.userIds.push(userId);
    batches.set(key, b);
  }
  for (const { userIds, list } of batches.values()) {
    const fees = [...new Set(list.map((l) => describeFee(l)))];
    const body =
      fees.length === 1
        ? `${list.map((l) => formatDate(l.startsAt)).join("、")} 改為：${fees[0]}`
        : list.map((l) => `${formatDate(l.startsAt)}：${describeFee(l)}`).join("\n");
    try {
      await notify({
        userIds,
        type: "session_changed",
        title: `收費變更：${group?.name ?? ""}`,
        body,
        link: `/sessions/${list[0].id}`,
      });
    } catch (e) {
      console.error("[notify] fee change failed", e);
    }
  }
}

/** 依固定時段產生未來 4 週的場次，並讓固定成員佔位 */
export async function ensureSessions(opts: { groupId?: string; scheduleId?: string; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const conds = [eq(schedules.active, true), isNull(groups.dissolvedAt)];
  if (opts.groupId) conds.push(eq(schedules.groupId, opts.groupId));
  if (opts.scheduleId) conds.push(eq(schedules.id, opts.scheduleId));
  const rows = await db
    .select({ schedule: schedules })
    .from(schedules)
    .innerJoin(groups, eq(groups.id, schedules.groupId))
    .where(and(...conds));

  for (const { schedule } of rows) {
    for (const occ of upcomingOccurrences(schedule, now)) {
      const [created] = await db
        .insert(sessions)
        .values({
          groupId: schedule.groupId,
          scheduleId: schedule.id,
          startsAt: occ.startsAt,
          endsAt: occ.endsAt,
          boardToken: newBoardToken(),
          ...snapshot(schedule, occ.startsAt),
        })
        .onConflictDoNothing({ target: [sessions.scheduleId, sessions.startsAt] })
        .returning({ id: sessions.id });
      if (created) await db.transaction((tx) => seatFixedMembers(tx, created.id));
    }
  }
}

/** 固定成員自動佔用正取名額（已經有報名紀錄的不重複產生，例如已請假） */
export async function seatFixedMembers(tx: Tx, sessionId: string) {
  const [session] = await tx.select().from(sessions).where(eq(sessions.id, sessionId)).for("update");
  if (!session?.scheduleId || session.status !== "scheduled") return;
  const fixed = await tx.select({ userId: fixedMembers.userId }).from(fixedMembers).where(eq(fixedMembers.scheduleId, session.scheduleId));
  const regs = (await tx.select().from(registrations).where(eq(registrations.sessionId, sessionId))) as Reg[];
  for (const userId of fixedMemberSeats(
    fixed.map((f) => f.userId),
    regs,
  )) {
    const status = placement(regs, session.capacity);
    const [row] = await tx
      .insert(registrations)
      .values({ sessionId, userId, status, isFixed: true, queuedAt: session.createdAt })
      .returning();
    regs.push(row as Reg);
  }
}

/**
 * 修改固定時段後：
 * - 尚未開放報名、也沒單獨調整過的場次，所有設定跟著改
 * - 其他還沒開始的場次只同步收費方式（單場改過收費的除外）
 */
export async function syncScheduleToSessions(scheduleId: string, now = new Date()) {
  const schedule = await db.query.schedules.findFirst({ where: eq(schedules.id, scheduleId) });
  if (!schedule) return;
  const future = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.scheduleId, scheduleId), gt(sessions.startsAt, now), eq(sessions.status, "scheduled")));
  const stale: string[] = [];
  for (const s of future) {
    if (!sessionFollowsSchedule(s, now)) continue;
    const day = taipeiParts(s.startsAt);
    // 停用或改了星期：舊場次移除，下面重新產生
    if (!schedule.active || day.weekday !== schedule.weekday) {
      stale.push(s.id);
      continue;
    }
    const [occ] = upcomingOccurrences(schedule, fromTaipei(day.year, day.month, day.day), 1);
    await db
      .update(sessions)
      .set({
        ...snapshot(schedule, occ.startsAt),
        // 單場改過收費的保留原本的收費
        ...(s.feeCustomized ? normalizeFee(s) : {}),
        startsAt: occ.startsAt,
        endsAt: occ.endsAt,
      })
      .where(eq(sessions.id, s.id));
  }
  await db
    .update(sessions)
    .set(normalizeFee(schedule))
    .where(
      and(
        eq(sessions.scheduleId, scheduleId),
        gt(sessions.startsAt, now),
        eq(sessions.status, "scheduled"),
        eq(sessions.feeCustomized, false),
      ),
    );
  if (stale.length) {
    // 尚未開放報名的場次只會有固定成員的佔位，可以安全刪除
    await db.delete(sessions).where(inArray(sessions.id, stale));
  }
  if (schedule.active) await ensureSessions({ scheduleId, now });
  await notifyFeeChanges(
    future.filter((s) => !stale.includes(s.id)),
    now,
  );
}

/** 加開一場（不屬於任何固定時段） */
export async function createExtraSession(input: Fee & {
  groupId: string;
  venueId: string;
  startsAt: Date;
  endsAt: Date;
  courts: number;
  capacity: number;
  cancelDeadlineHours: number | null;
  levelMin: number | null;
  levelMax: number | null;
  waitlistMode: "auto" | "manual";
}) {
  const [row] = await db
    .insert(sessions)
    .values({
      groupId: input.groupId,
      venueId: input.venueId,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      courts: input.courts,
      capacity: input.capacity,
      cancelDeadlineAt: cancelDeadlineAt(input.startsAt, input.cancelDeadlineHours),
      ...normalizeFee(input),
      levelMin: input.levelMin,
      levelMax: input.levelMax,
      waitlistMode: input.waitlistMode,
      boardToken: newBoardToken(),
      customized: true,
    })
    .returning();
  return row;
}

/** 單場修改收費方式；之後固定時段改收費不會再蓋掉這一場 */
export async function setSessionFee(sessionId: string, fee: Fee | null) {
  const session = await db.query.sessions.findFirst({ where: eq(sessions.id, sessionId) });
  if (!session) throw new Error("找不到場次");
  if (fee) {
    await db.update(sessions).set({ ...normalizeFee(fee), feeCustomized: true }).where(eq(sessions.id, sessionId));
    await notifyFeeChanges([session]);
    return;
  }
  // 改回跟固定時段一樣
  if (!session.scheduleId) return;
  const schedule = await db.query.schedules.findFirst({ where: eq(schedules.id, session.scheduleId) });
  if (!schedule) return;
  await db.update(sessions).set({ ...normalizeFee(schedule), feeCustomized: false }).where(eq(sessions.id, sessionId));
  await notifyFeeChanges([session]);
}

/** 場次結束後：刪除未開打的預排比賽，標記已結束 */
export async function finalizeEndedSessions(now = new Date()) {
  const ended = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(sql`${sessions.endsAt} < ${now}`, isNull(sessions.finalizedAt), eq(sessions.status, "scheduled")));
  for (const s of ended) {
    await db.execute(sql`delete from matches where session_id = ${s.id} and status = 'planned'`);
    // 還在場上的比賽視為結束（沒有比分，不影響場數以外的統計）
    await db.execute(sql`update matches set status = 'finished', ended_at = coalesce(ended_at, now()) where session_id = ${s.id} and status = 'playing'`);
    await db.update(sessions).set({ status: "finished", finalizedAt: now }).where(eq(sessions.id, s.id));
  }
  return ended.map((s) => s.id);
}
