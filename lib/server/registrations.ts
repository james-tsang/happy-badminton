import "server-only";
import { and, eq } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { groupMembers, groups, registrations, sessions, users, type Session } from "@/db/schema";
import { effectiveLevel, formatLevelRange, levelInRange } from "@/lib/level";
import { PermissionError, assertCan, can, tierOf, type Membership } from "@/lib/permissions";
import { isLateCancel, placement, promotions, type Reg } from "@/lib/registration";
import { canRegisterAt, tierOpensAt } from "@/lib/schedule";
import { formatDate, formatDateTime } from "@/lib/time";
import { UserError } from "@/lib/errors";
import { profileComplete } from "./current-user";
import { notify, type NotifyInput } from "./notifications";

export class RegistrationError extends UserError {}

type Pending = NotifyInput[];

async function lockSession(tx: Tx, sessionId: string): Promise<Session> {
  const [s] = await tx.select().from(sessions).where(eq(sessions.id, sessionId)).for("update");
  if (!s) throw new RegistrationError("找不到場次");
  return s;
}

async function loadRegs(tx: Tx, sessionId: string): Promise<(Reg & { userId: string | null })[]> {
  return (await tx.select().from(registrations).where(eq(registrations.sessionId, sessionId))) as Reg[];
}

async function setStatus(tx: Tx, id: string, status: Reg["status"], extra: Partial<typeof registrations.$inferInsert> = {}) {
  await tx
    .update(registrations)
    .set({ status, statusChangedAt: new Date(), ...extra })
    .where(eq(registrations.id, id));
}

/** 依設定自動遞補，回傳要發的通知 */
async function autoPromote(tx: Tx, session: Session, groupName: string): Promise<Pending> {
  const regs = await loadRegs(tx, session.id);
  const ids = promotions(regs, session.capacity, session.waitlistMode);
  const out: Pending = [];
  for (const id of ids) {
    await setStatus(tx, id, "confirmed");
    const r = regs.find((x) => x.id === id)!;
    if (r.userId)
      out.push({
        userIds: [r.userId],
        type: "waitlist_promoted",
        title: `候補轉正取：${groupName} ${formatDateTime(session.startsAt)}`,
        body: "你已經從候補轉為正取，記得準時到場！不能來請記得取消。",
        link: `/sessions/${session.id}`,
      });
  }
  return out;
}

async function flush(pending: Pending) {
  for (const n of pending) {
    try {
      await notify(n);
    } catch (e) {
      console.error("[notify] failed", e);
    }
  }
}

async function groupOf(tx: Tx, groupId: string) {
  const [g] = await tx.select().from(groups).where(eq(groups.id, groupId));
  return g;
}

async function staffWith(tx: Tx, groupId: string, permission: Parameters<typeof can>[1]) {
  const rows = await tx.select().from(groupMembers).where(eq(groupMembers.groupId, groupId));
  return rows.filter((m) => can(m as Membership, permission)).map((m) => m.userId);
}

function assertOpenForChanges(session: Session, now: Date) {
  if (session.status !== "scheduled") throw new RegistrationError("這個場次已經結束或取消");
  if (session.startsAt <= now) throw new RegistrationError("場次已經開始，無法變更報名");
}

/** 報名 */
export async function register(sessionId: string, userId: string, now = new Date()) {
  const pending: Pending = [];
  const result = await db.transaction(async (tx) => {
    const session = await lockSession(tx, sessionId);
    assertOpenForChanges(session, now);
    const group = await groupOf(tx, session.groupId);
    if (group.dissolvedAt) throw new RegistrationError("這個團已解散");

    const [user] = await tx.select().from(users).where(eq(users.id, userId));
    if (!profileComplete(user)) throw new RegistrationError("PROFILE_INCOMPLETE");

    let [member] = await tx
      .select()
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, group.id), eq(groupMembers.userId, userId)));
    if (!member && group.visibility === "private") throw new RegistrationError("這是不公開的團，需要透過邀請連結加入");

    const tier = tierOf(member?.role);
    if (!canRegisterAt(now, session.registrationOpensAt, session.batchOffsets, tier)) {
      const t = tierOpensAt(session.registrationOpensAt, session.batchOffsets, tier)!;
      throw new RegistrationError(`報名將於 ${formatDateTime(t)} 開放`);
    }

    // 報名過的人自動列入成員名單，身分為「外部」
    if (!member) {
      [member] = await tx.insert(groupMembers).values({ groupId: group.id, userId, role: "external" }).returning();
    }

    const regs = await loadRegs(tx, sessionId);
    const existing = regs.find((r) => r.userId === userId);
    if (existing && existing.status !== "cancelled" && existing.status !== "on_leave")
      throw new RegistrationError("你已經報名這一場了");

    // 程度限制：團內成員用有效等級，外部的人用自評等級
    const level = member.role === "external" ? user.selfLevel : effectiveLevel(member.groupLevel, user.selfLevel);
    const needsApproval = !levelInRange(level, session.levelMin, session.levelMax);
    const status = needsApproval ? "pending_approval" : placement(regs, session.capacity);

    if (existing) {
      await setStatus(tx, existing.id, status, { queuedAt: now, cancelledLate: false });
    } else {
      await tx.insert(registrations).values({ sessionId, userId, status, queuedAt: now });
    }

    const when = `${group.name} ${formatDateTime(session.startsAt)}`;
    if (needsApproval) {
      pending.push({
        userIds: await staffWith(tx, group.id, "approve_level"),
        type: "level_approval",
        title: `程度不符待核准：${user.nickname}`,
        body: `${when}（限 ${formatLevelRange(session.levelMin, session.levelMax)}，對方 ${level ?? "-"} 級）`,
        link: `/sessions/${sessionId}`,
      });
    } else {
      pending.push({
        userIds: [userId],
        type: "registered",
        title: status === "confirmed" ? `報名成功：${when}` : `已排入候補：${when}`,
        link: `/sessions/${sessionId}`,
      });
    }
    return status;
  });
  await flush(pending);
  return result;
}

/** 取消報名（截止後取消會標記，之後信用紀錄用） */
export async function cancelRegistration(sessionId: string, userId: string, now = new Date()) {
  const pending: Pending = [];
  await db.transaction(async (tx) => {
    const session = await lockSession(tx, sessionId);
    assertOpenForChanges(session, now);
    const [reg] = await tx
      .select()
      .from(registrations)
      .where(and(eq(registrations.sessionId, sessionId), eq(registrations.userId, userId)));
    if (!reg || reg.status === "cancelled") throw new RegistrationError("你沒有報名這一場");
    const late = reg.status === "confirmed" && isLateCancel(now, session.cancelDeadlineAt);
    await setStatus(tx, reg.id, "cancelled", { cancelledLate: late });
    pending.push(...(await autoPromote(tx, session, (await groupOf(tx, session.groupId)).name)));
  });
  await flush(pending);
}

/** 固定成員請假：名額隨即釋出 */
export async function takeLeave(sessionId: string, userId: string, now = new Date()) {
  const pending: Pending = [];
  await db.transaction(async (tx) => {
    const session = await lockSession(tx, sessionId);
    assertOpenForChanges(session, now);
    const [reg] = await tx
      .select()
      .from(registrations)
      .where(and(eq(registrations.sessionId, sessionId), eq(registrations.userId, userId)));
    if (!reg?.isFixed || (reg.status !== "confirmed" && reg.status !== "waitlisted"))
      throw new RegistrationError("只有固定成員可以請假");
    await setStatus(tx, reg.id, "on_leave");
    pending.push(...(await autoPromote(tx, session, (await groupOf(tx, session.groupId)).name)));
  });
  await flush(pending);
}

/** 請假後回來：有空位就正取，沒有就排候補 */
export async function cancelLeave(sessionId: string, userId: string, now = new Date()) {
  await db.transaction(async (tx) => {
    const session = await lockSession(tx, sessionId);
    assertOpenForChanges(session, now);
    const regs = await loadRegs(tx, sessionId);
    const reg = regs.find((r) => r.userId === userId);
    if (!reg || reg.status !== "on_leave") throw new RegistrationError("你沒有請假");
    await setStatus(tx, reg.id, placement(regs, session.capacity), { queuedAt: now });
  });
}

// ---------- 幹部操作 ----------

async function staffContext(tx: Tx, sessionId: string, actorId: string) {
  const session = await lockSession(tx, sessionId);
  const group = await groupOf(tx, session.groupId);
  const [m] = await tx
    .select()
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, group.id), eq(groupMembers.userId, actorId)));
  return { session, group, membership: (m ?? null) as Membership | null };
}

/** 手動遞補：把某位候補轉正取 */
export async function manualPromote(sessionId: string, regId: string, actorId: string) {
  const pending: Pending = [];
  await db.transaction(async (tx) => {
    const { session, group, membership } = await staffContext(tx, sessionId, actorId);
    assertCan(membership, "manage_registrations");
    const [reg] = await tx.select().from(registrations).where(eq(registrations.id, regId));
    if (reg?.sessionId !== sessionId || reg.status !== "waitlisted") throw new RegistrationError("這位不在候補名單");
    await setStatus(tx, regId, "confirmed");
    if (reg.userId)
      pending.push({
        userIds: [reg.userId],
        type: "waitlist_promoted",
        title: `候補轉正取：${group.name} ${formatDateTime(session.startsAt)}`,
        body: "你已經從候補轉為正取，記得準時到場！",
        link: `/sessions/${sessionId}`,
      });
  });
  await flush(pending);
}

/** 從名單移除（幹部） */
export async function removeRegistration(sessionId: string, regId: string, actorId: string) {
  const pending: Pending = [];
  await db.transaction(async (tx) => {
    const { session, group, membership } = await staffContext(tx, sessionId, actorId);
    assertCan(membership, "manage_registrations");
    const [reg] = await tx.select().from(registrations).where(eq(registrations.id, regId));
    if (reg?.sessionId !== sessionId) throw new RegistrationError("找不到報名");
    await setStatus(tx, regId, "cancelled");
    pending.push(...(await autoPromote(tx, session, group.name)));
  });
  await flush(pending);
}

/** 核准或拒絕程度不符的報名 */
export async function decideLevelApproval(sessionId: string, regId: string, approve: boolean, actorId: string) {
  const pending: Pending = [];
  await db.transaction(async (tx) => {
    const { session, group, membership } = await staffContext(tx, sessionId, actorId);
    assertCan(membership, "approve_level");
    const regs = await loadRegs(tx, sessionId);
    const reg = regs.find((r) => r.id === regId);
    if (!reg || reg.status !== "pending_approval") throw new RegistrationError("這筆報名不需要核准");
    // 核准後依原本的報名時間排入
    const status = approve ? placement(regs, session.capacity) : "cancelled";
    await setStatus(tx, regId, status);
    if (reg.userId)
      pending.push({
        userIds: [reg.userId],
        type: "approval_result",
        title: `${approve ? "報名已核准" : "報名未核准"}：${group.name} ${formatDate(session.startsAt)}`,
        body: approve ? (status === "confirmed" ? "你是正取。" : "目前排在候補。") : undefined,
        link: `/sessions/${sessionId}`,
      });
  });
  await flush(pending);
}

/** 單場調整場數、人數；人數調高會自動遞補，調低不會把人降回候補 */
export async function adjustSession(sessionId: string, actorId: string, input: { courts: number; capacity: number }) {
  const pending: Pending = [];
  await db.transaction(async (tx) => {
    const { session, group, membership } = await staffContext(tx, sessionId, actorId);
    assertCan(membership, "adjust_session");
    if (session.status !== "scheduled") throw new RegistrationError("這個場次已經結束或取消");
    if (input.courts < 1 || input.capacity < 1) throw new RegistrationError("場數與人數至少 1");
    await tx.update(sessions).set({ courts: input.courts, capacity: input.capacity, customized: true }).where(eq(sessions.id, sessionId));
    pending.push(...(await autoPromote(tx, { ...session, capacity: input.capacity }, group.name)));
  });
  await flush(pending);
}

/** 團主取消場次，通知所有報名者 */
export async function cancelSession(sessionId: string, actorId: string) {
  const pending: Pending = [];
  await db.transaction(async (tx) => {
    const { session, group, membership } = await staffContext(tx, sessionId, actorId);
    if (!can(membership, "edit_schedules")) throw new PermissionError();
    if (session.status !== "scheduled") throw new RegistrationError("這個場次已經結束或取消");
    await tx.update(sessions).set({ status: "cancelled", customized: true }).where(eq(sessions.id, sessionId));
    const regs = await loadRegs(tx, sessionId);
    pending.push({
      userIds: regs.filter((r) => r.status !== "cancelled" && r.userId).map((r) => r.userId!),
      type: "session_changed",
      title: `場次取消：${group.name} ${formatDateTime(session.startsAt)}`,
      link: `/sessions/${sessionId}`,
    });
  });
  await flush(pending);
}

/** 團主修改單場時間，通知所有報名者 */
export async function rescheduleSession(sessionId: string, actorId: string, startsAt: Date, endsAt: Date) {
  const pending: Pending = [];
  await db.transaction(async (tx) => {
    const { session, group, membership } = await staffContext(tx, sessionId, actorId);
    if (!can(membership, "edit_schedules")) throw new PermissionError();
    if (endsAt <= startsAt) throw new RegistrationError("結束時間要晚於開始時間");
    const shift = startsAt.getTime() - session.startsAt.getTime();
    await tx
      .update(sessions)
      .set({
        startsAt,
        endsAt,
        customized: true,
        cancelDeadlineAt: session.cancelDeadlineAt ? new Date(session.cancelDeadlineAt.getTime() + shift) : null,
      })
      .where(eq(sessions.id, sessionId));
    const regs = await loadRegs(tx, sessionId);
    pending.push({
      userIds: regs.filter((r) => r.status !== "cancelled" && r.userId).map((r) => r.userId!),
      type: "session_changed",
      title: `場次時間變更：${group.name}`,
      body: `改為 ${formatDateTime(startsAt)}`,
      link: `/sessions/${sessionId}`,
    });
  });
  await flush(pending);
}
