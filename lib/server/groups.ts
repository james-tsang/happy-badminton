import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { fixedMembers, groupCreationCodes, groupMembers, groups, registrations, sessions, venues } from "@/db/schema";
import { FormError, bool, int, oneOf, str } from "@/lib/form";
import { seatFixedMembers } from "./sessions";
import { isValidLevel } from "@/lib/level";
import { FEE_TYPES, normalizeFee } from "@/lib/schedule";
import { parseTime } from "@/lib/time";

/** 場館為共用資料：同名同地址只建立一次 */
export async function findOrCreateVenue(name: string, address: string | null) {
  const existing = await db.query.venues.findFirst({
    where: and(eq(venues.name, name), address ? eq(venues.address, address) : sql`${venues.address} is null`),
  });
  if (existing) return existing;
  const [row] = await db.insert(venues).values({ name, address }).returning();
  return row;
}

/** 收費欄位（FeeFields 送出的表單） */
export function parseFeeForm(fd: FormData) {
  return normalizeFee({
    feeType: oneOf(fd, "feeType", FEE_TYPES, "flat"),
    feeAmount: int(fd, "feeAmount"),
    feeMale: int(fd, "feeMale"),
    feeFemale: int(fd, "feeFemale"),
    feeCourt: int(fd, "feeCourt"),
    feeShuttle: int(fd, "feeShuttle"),
    shuttleCount: int(fd, "shuttleCount"),
    shuttleGrade: str(fd, "shuttleGrade"),
    feeNote: str(fd, "feeNote"),
  });
}

export function parseScheduleForm(fd: FormData) {
  const weekday = int(fd, "weekday");
  const startTime = str(fd, "startTime");
  const endTime = str(fd, "endTime");
  const courts = int(fd, "courts");
  const capacity = int(fd, "capacity");
  const venueName = str(fd, "venueName");
  if (!venueName) throw new FormError("請填場館名稱");
  if (weekday == null || weekday < 0 || weekday > 6) throw new FormError("請選星期");
  if (!startTime || !endTime) throw new FormError("請選時間");
  if (parseTime(startTime) === parseTime(endTime)) throw new FormError("開始與結束時間不能相同");
  if (!courts || courts < 1) throw new FormError("場數至少 1");
  if (!capacity || capacity < 1) throw new FormError("人數至少 1");

  const openWeekday = int(fd, "openWeekday");
  const openTime = str(fd, "openTime");
  if ((openWeekday == null) !== (openTime == null)) throw new FormError("報名開放時間要同時選星期與時間");

  const levelMin = int(fd, "levelMin");
  const levelMax = int(fd, "levelMax");
  if (levelMin != null && !isValidLevel(levelMin)) throw new FormError("程度下限不正確");
  if (levelMax != null && !isValidLevel(levelMax)) throw new FormError("程度上限不正確");
  if (levelMin != null && levelMax != null && levelMin > levelMax) throw new FormError("程度下限不能高於上限");

  const batchMember = int(fd, "batchMember");
  const batchExternal = int(fd, "batchExternal");
  const batchOffsets =
    batchMember || batchExternal ? { staff: 0, member: (batchMember ?? 0) * 60, external: (batchExternal ?? 0) * 60 } : null;

  return {
    venue: { name: venueName, address: str(fd, "venueAddress") },
    values: {
      weekday,
      startTime,
      endTime,
      courts,
      capacity,
      openWeekday,
      openTime,
      batchOffsets,
      cancelDeadlineHours: int(fd, "cancelDeadlineHours"),
      waitlistMode: oneOf(fd, "waitlistMode", ["auto", "manual"] as const, "auto"),
      ...parseFeeForm(fd),
      levelMin,
      levelMax,
      beginnerFriendly: bool(fd, "beginnerFriendly"),
      genderFriendly: bool(fd, "genderFriendly"),
    },
  };
}

export function newInviteToken() {
  return randomBytes(12).toString("base64url");
}

/** 開團邀請碼：檢查並標記已使用（超級管理員不需要） */
export async function consumeCreationCode(code: string | null, userId: string, isSuperAdmin: boolean) {
  if (isSuperAdmin) return;
  if (!code) throw new FormError("目前需要開團邀請碼才能開團");
  const [row] = await db
    .update(groupCreationCodes)
    .set({ usedBy: userId, usedAt: new Date() })
    .where(and(eq(groupCreationCodes.code, code.trim().toUpperCase()), sql`${groupCreationCodes.usedBy} is null`))
    .returning();
  if (!row) throw new FormError("開團邀請碼無效或已使用");
}

/** 移除固定成員：取消他在未來場次的固定佔位 */
export async function removeFixedMember(scheduleId: string, userId: string) {
  await db.delete(fixedMembers).where(and(eq(fixedMembers.scheduleId, scheduleId), eq(fixedMembers.userId, userId)));
  const future = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.scheduleId, scheduleId), gt(sessions.startsAt, new Date()), eq(sessions.status, "scheduled")));
  if (!future.length) return [];
  const affected = await db
    .update(registrations)
    .set({ isFixed: false })
    .where(
      and(
        inArray(
          registrations.sessionId,
          future.map((f) => f.id),
        ),
        eq(registrations.userId, userId),
        eq(registrations.isFixed, true),
      ),
    )
    .returning({ sessionId: registrations.sessionId });
  return affected.map((a) => a.sessionId);
}

/**
 * 一次設定某個固定時段的固定成員：新加入的在未來場次自動佔位，
 * 拿掉的保留報名但不再算固定（也就不再免單次收費）
 */
export async function setFixedMembers(scheduleId: string, userIds: string[]) {
  const current = await db.select({ userId: fixedMembers.userId }).from(fixedMembers).where(eq(fixedMembers.scheduleId, scheduleId));
  const have = new Set(current.map((c) => c.userId));
  const want = new Set(userIds);
  const added = [...want].filter((u) => !have.has(u));
  const removed = [...have].filter((u) => !want.has(u));
  if (added.length) {
    await db.insert(fixedMembers).values(added.map((userId) => ({ scheduleId, userId }))).onConflictDoNothing();
    const future = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.scheduleId, scheduleId), gt(sessions.startsAt, new Date()), eq(sessions.status, "scheduled")));
    for (const f of future) {
      // 已經報名的人改標成固定；還沒報名的自動佔位
      await db
        .update(registrations)
        .set({ isFixed: true })
        .where(and(eq(registrations.sessionId, f.id), inArray(registrations.userId, added)));
      await db.transaction((tx) => seatFixedMembers(tx, f.id));
    }
  }
  for (const u of removed) await removeFixedMember(scheduleId, u);
  return { added: added.length, removed: removed.length };
}

export async function groupWithMembership(groupId: string, userId: string | null | undefined) {
  const group = await db.query.groups.findFirst({ where: eq(groups.id, groupId) });
  if (!group) return { group: null, membership: null };
  const membership = userId
    ? ((await db.query.groupMembers.findFirst({
        where: and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)),
      })) ?? null)
    : null;
  return { group, membership };
}
