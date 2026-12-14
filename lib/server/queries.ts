import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { groupMembers, groups, notifications, registrations, schedules, sessions, users, venues } from "@/db/schema";
import { addDays, startOfTaipeiDay } from "@/lib/time";

const sessionCols = {
  id: sessions.id,
  startsAt: sessions.startsAt,
  endsAt: sessions.endsAt,
  status: sessions.status,
  courts: sessions.courts,
  capacity: sessions.capacity,
  groupId: groups.id,
  groupName: groups.name,
  venueName: venues.name,
};

/** 我報名的場次（接下來或過去） */
export async function mySessions(userId: string, when: "upcoming" | "past") {
  const now = new Date();
  return db
    .select({ ...sessionCols, regStatus: registrations.status, regId: registrations.id })
    .from(registrations)
    .innerJoin(sessions, eq(sessions.id, registrations.sessionId))
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .innerJoin(venues, eq(venues.id, sessions.venueId))
    .where(
      and(
        eq(registrations.userId, userId),
        ne(registrations.status, "cancelled"),
        when === "upcoming" ? gte(sessions.endsAt, now) : lt(sessions.endsAt, now),
      ),
    )
    .orderBy(when === "upcoming" ? asc(sessions.startsAt) : desc(sessions.startsAt))
    .limit(50);
}

/** 今天的場次：我是正取，或我是幹部以上 */
export async function todaySessions(userId: string) {
  const start = startOfTaipeiDay(new Date());
  const end = addDays(start, 1);
  const staffGroups = db
    .select({ id: groupMembers.groupId })
    .from(groupMembers)
    .where(and(eq(groupMembers.userId, userId), inArray(groupMembers.role, ["owner", "staff"])));
  const confirmed = db
    .select({ id: registrations.sessionId })
    .from(registrations)
    .where(and(eq(registrations.userId, userId), eq(registrations.status, "confirmed")));
  return db
    .select(sessionCols)
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .innerJoin(venues, eq(venues.id, sessions.venueId))
    .where(
      and(
        gte(sessions.startsAt, start),
        lt(sessions.startsAt, end),
        ne(sessions.status, "cancelled"),
        sql`(${sessions.id} in ${confirmed} or ${sessions.groupId} in ${staffGroups})`,
      ),
    )
    .orderBy(asc(sessions.startsAt));
}

export async function myGroups(userId: string) {
  return db
    .select({ id: groups.id, name: groups.name, role: groupMembers.role, visibility: groups.visibility, permissions: groupMembers.permissions })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(eq(groupMembers.userId, userId), isNull(groups.dissolvedAt)))
    .orderBy(sql`case ${groupMembers.role} when 'owner' then 0 when 'staff' then 1 when 'member' then 2 else 3 end`, asc(groups.name));
}

export async function unreadCount(userId: string) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return row?.n ?? 0;
}

export async function groupSchedules(groupId: string, activeOnly = true) {
  return db
    .select({ schedule: schedules, venueName: venues.name, venueAddress: venues.address })
    .from(schedules)
    .innerJoin(venues, eq(venues.id, schedules.venueId))
    .where(and(eq(schedules.groupId, groupId), activeOnly ? eq(schedules.active, true) : undefined))
    .orderBy(asc(schedules.weekday), asc(schedules.startTime));
}

/** 團的接下來場次，含正取與候補人數 */
export async function upcomingGroupSessions(groupId: string, limit = 12) {
  return db
    .select({
      ...sessionCols,
      registrationOpensAt: sessions.registrationOpensAt,
      confirmed: sql<number>`(select count(*)::int from registrations r where r.session_id = ${sessions.id} and r.status = 'confirmed')`,
      waitlisted: sql<number>`(select count(*)::int from registrations r where r.session_id = ${sessions.id} and r.status = 'waitlisted')`,
    })
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .innerJoin(venues, eq(venues.id, sessions.venueId))
    .where(and(eq(sessions.groupId, groupId), gte(sessions.endsAt, new Date()), ne(sessions.status, "finished")))
    .orderBy(asc(sessions.startsAt))
    .limit(limit);
}

export async function recentGroupSessions(groupId: string, limit = 20) {
  return db
    .select(sessionCols)
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .innerJoin(venues, eq(venues.id, sessions.venueId))
    .where(and(eq(sessions.groupId, groupId), lt(sessions.startsAt, addDays(new Date(), 1)), ne(sessions.status, "cancelled")))
    .orderBy(desc(sessions.startsAt))
    .limit(limit);
}

export async function sessionDetail(sessionId: string) {
  const [row] = await db
    .select({ session: sessions, group: groups, venue: venues })
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .innerJoin(venues, eq(venues.id, sessions.venueId))
    .where(eq(sessions.id, sessionId));
  if (!row) return null;
  const regs = await db
    .select({
      id: registrations.id,
      userId: registrations.userId,
      status: registrations.status,
      isFixed: registrations.isFixed,
      queuedAt: registrations.queuedAt,
      cancelledLate: registrations.cancelledLate,
      nickname: users.nickname,
      avatarUrl: users.avatarUrl,
      selfLevel: users.selfLevel,
      sex: users.sex,
      deletedAt: users.deletedAt,
      groupLevel: groupMembers.groupLevel,
      role: groupMembers.role,
    })
    .from(registrations)
    .leftJoin(users, eq(users.id, registrations.userId))
    .leftJoin(groupMembers, and(eq(groupMembers.userId, registrations.userId), eq(groupMembers.groupId, row.group.id)))
    .where(eq(registrations.sessionId, sessionId))
    .orderBy(asc(registrations.queuedAt), asc(registrations.id));
  return { ...row, regs };
}

export function displayName(u: { nickname: string | null; deletedAt?: Date | null } | null | undefined) {
  if (!u || u.deletedAt) return "已刪除的使用者";
  return u.nickname ?? "（未填暱稱）";
}
