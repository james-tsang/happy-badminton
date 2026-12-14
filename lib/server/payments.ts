import "server-only";
import { and, eq, inArray, ne, or, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { groupMembers, paymentEvents, payments, registrations, sessions, users } from "@/db/schema";
import { FormError } from "@/lib/form";
import { assertCan } from "@/lib/permissions";
import { feeFor, splitPerPerson } from "@/lib/schedule";

/** 收款清單：該場正取、收費方式為單次收費的人（固定成員設「不需單次收費」不列入） */
export async function collectionList(sessionId: string) {
  const session = await db.query.sessions.findFirst({ where: eq(sessions.id, sessionId) });
  if (!session) return null;
  const rows = await db
    .select({
      userId: registrations.userId,
      nickname: users.nickname,
      realName: users.realName,
      realNameVisibility: users.realNameVisibility,
      sex: users.sex,
      deletedAt: users.deletedAt,
      paymentId: payments.id,
      status: payments.status,
      amount: payments.amount,
      method: payments.method,
      paidAt: payments.paidAt,
    })
    .from(registrations)
    .innerJoin(users, eq(users.id, registrations.userId))
    .leftJoin(groupMembers, and(eq(groupMembers.userId, registrations.userId), eq(groupMembers.groupId, session.groupId)))
    .leftJoin(payments, and(eq(payments.sessionId, sessionId), eq(payments.userId, registrations.userId)))
    .where(
      and(
        eq(registrations.sessionId, sessionId),
        eq(registrations.status, "confirmed"),
        or(isNull(groupMembers.billing), ne(groupMembers.billing, "none")),
      ),
    );
  // 均分：總額除以當場所有正取（包含不需單次收費的人）
  const [{ n: confirmedTotal }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(registrations)
    .where(and(eq(registrations.sessionId, sessionId), eq(registrations.status, "confirmed")));
  const list = rows.map((r) => ({
    ...r,
    status: r.status ?? "unpaid",
    due: r.amount ?? feeFor(session, r.sex) ?? splitPerPerson(session, confirmedTotal),
  }));
  return { session, list };
}

export async function markPayments(input: {
  sessionId: string;
  actorId: string;
  userIds: string[];
  status: "unpaid" | "paid" | "refunded";
  method: "cash" | "transfer" | "line_pay" | "season" | null;
}) {
  const session = await db.query.sessions.findFirst({ where: eq(sessions.id, input.sessionId) });
  if (!session) throw new FormError("找不到場次");
  const m = await db.query.groupMembers.findFirst({ where: and(eq(groupMembers.groupId, session.groupId), eq(groupMembers.userId, input.actorId)) });
  assertCan(m ?? null, "mark_payment");
  if (!input.userIds.length) throw new FormError("請先勾選人");

  const data = await collectionList(input.sessionId);
  const allowed = new Map(data!.list.map((r) => [r.userId!, r]));
  const now = new Date();
  await db.transaction(async (tx) => {
    for (const userId of input.userIds) {
      const row = allowed.get(userId);
      if (!row) continue;
      const from = row.status;
      if (from === input.status) continue;
      const [p] = await tx
        .insert(payments)
        .values({
          sessionId: input.sessionId,
          userId,
          status: input.status,
          amount: row.due,
          method: input.status === "paid" ? input.method : null,
          handledBy: input.actorId,
          paidAt: input.status === "paid" ? now : null,
        })
        .onConflictDoUpdate({
          target: [payments.sessionId, payments.userId],
          set: {
            status: input.status,
            method: input.status === "paid" ? input.method : null,
            handledBy: input.actorId,
            paidAt: input.status === "paid" ? now : null,
            updatedAt: now,
          },
        })
        .returning();
      // 保留修改紀錄（勾錯改回未付也看得到）
      await tx.insert(paymentEvents).values({ paymentId: p.id, fromStatus: from, toStatus: input.status, actorId: input.actorId });
    }
  });
}

export async function paymentHistory(sessionId: string) {
  return db
    .select({
      at: paymentEvents.createdAt,
      from: paymentEvents.fromStatus,
      to: paymentEvents.toStatus,
      who: users.nickname,
      paymentUserId: payments.userId,
    })
    .from(paymentEvents)
    .innerJoin(payments, eq(payments.id, paymentEvents.paymentId))
    .leftJoin(users, eq(users.id, paymentEvents.actorId))
    .where(eq(payments.sessionId, sessionId))
    .orderBy(paymentEvents.createdAt);
}

export async function userNames(ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await db.select({ id: users.id, nickname: users.nickname }).from(users).where(inArray(users.id, ids));
  return new Map(rows.map((r) => [r.id, r.nickname ?? "?"]));
}
