import { db } from "@/db";
import { groupMembers, groups, schedules, sessions, users, venues } from "@/db/schema";
import { generatePersonalCode } from "@/lib/personal-code";

let n = 0;

export async function makeUser(opts: { nickname?: string; level?: number | null; sex?: "male" | "female"; complete?: boolean } = {}) {
  n++;
  const complete = opts.complete ?? true;
  const [u] = await db
    .insert(users)
    .values({
      nickname: complete ? (opts.nickname ?? `user${n}`) : null,
      selfLevel: complete ? (opts.level === undefined ? 8 : opts.level) : null,
      sex: complete ? (opts.sex ?? "male") : null,
      personalCode: generatePersonalCode(),
    })
    .returning();
  return u;
}

export async function makeGroup(ownerId: string, opts: { visibility?: "public" | "private" } = {}) {
  const [g] = await db.insert(groups).values({ name: `團${++n}`, ownerId, visibility: opts.visibility ?? "public" }).returning();
  await db.insert(groupMembers).values({ groupId: g.id, userId: ownerId, role: "owner" });
  const [v] = await db.insert(venues).values({ name: `場館${n}` }).returning();
  return { group: g, venue: v };
}

export async function addMember(groupId: string, userId: string, role: "staff" | "member" | "external" = "member", permissions: string[] = []) {
  const [m] = await db.insert(groupMembers).values({ groupId, userId, role, permissions }).returning();
  return m;
}

export async function makeSession(
  groupId: string,
  venueId: string,
  opts: Partial<typeof sessions.$inferInsert> = {},
) {
  const startsAt = opts.startsAt ?? new Date(Date.now() + 3 * 86_400_000);
  const [s] = await db
    .insert(sessions)
    .values({
      groupId,
      venueId,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 3 * 3_600_000),
      courts: 2,
      capacity: 4,
      feeType: "flat",
      feeAmount: 250,
      boardToken: `tok${++n}`,
      ...opts,
    })
    .returning();
  return s;
}

export async function makeSchedule(groupId: string, venueId: string, opts: Partial<typeof schedules.$inferInsert> = {}) {
  const [s] = await db
    .insert(schedules)
    .values({ groupId, venueId, weekday: 0, startTime: "14:00", endTime: "17:00", courts: 2, capacity: 4, ...opts })
    .returning();
  return s;
}
