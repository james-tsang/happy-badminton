"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "@/db";
import { fixedMembers, groupMembers, groups, schedules, sessions } from "@/db/schema";
import { FormError, bool, errorMessage, int, oneOf, str } from "@/lib/form";
import { isValidLevel } from "@/lib/level";
import { assertCan, isStaffPermission, type Action } from "@/lib/permissions";
import { actor, membershipOf } from "@/lib/server/current-user";
import {
  consumeCreationCode,
  findOrCreateVenue,
  newInviteToken,
  parseScheduleForm,
  removeFixedMember,
} from "@/lib/server/groups";
import { notify } from "@/lib/server/notifications";
import { createExtraSession, ensureSessions, seatFixedMembers, syncScheduleToSessions } from "@/lib/server/sessions";
import { fromTaipei, parseTime } from "@/lib/time";

type State = { error?: string; ok?: string } | null | undefined;

async function ctx(groupId: string, action: Action) {
  const me = await actor();
  const membership = await membershipOf(groupId, me.id);
  assertCan(membership, action);
  const group = await db.query.groups.findFirst({ where: eq(groups.id, groupId) });
  if (!group || group.dissolvedAt) throw new FormError("找不到這個團");
  return { me, membership: membership!, group };
}

function gid(fd: FormData) {
  const id = str(fd, "groupId");
  if (!id) throw new FormError("缺少團");
  return id;
}

// ---------- 開團 ----------

export async function createGroup(_: State, fd: FormData): Promise<State> {
  let groupId: string;
  try {
    const me = await actor();
    const name = str(fd, "name");
    if (!name) throw new FormError("請填團名");
    const schedule = parseScheduleForm(fd);
    await consumeCreationCode(str(fd, "creationCode"), me.id, me.platformRole === "super_admin");
    const venue = await findOrCreateVenue(schedule.venue.name, schedule.venue.address);

    const [group] = await db
      .insert(groups)
      .values({
        name: name.slice(0, 40),
        intro: str(fd, "intro"),
        ownerId: me.id,
        visibility: oneOf(fd, "visibility", ["public", "private"] as const, "public"),
        contactInfo: str(fd, "contactInfo"),
        inviteToken: newInviteToken(),
      })
      .returning();
    await db.insert(groupMembers).values({ groupId: group.id, userId: me.id, role: "owner" });
    await db.insert(schedules).values({ groupId: group.id, venueId: venue.id, ...schedule.values });
    await ensureSessions({ groupId: group.id });
    groupId = group.id;
  } catch (e) {
    return { error: errorMessage(e) };
  }
  redirect(`/groups/${groupId}`);
}

// ---------- 團的資料（只有團主） ----------

export async function updateGroup(_: State, fd: FormData): Promise<State> {
  try {
    const { group } = await ctx(gid(fd), "edit_group");
    const name = str(fd, "name");
    if (!name) throw new FormError("請填團名");
    await db
      .update(groups)
      .set({
        name: name.slice(0, 40),
        intro: str(fd, "intro"),
        visibility: oneOf(fd, "visibility", ["public", "private"] as const, group.visibility),
        contactInfo: str(fd, "contactInfo"),
        shuttleInfo: str(fd, "shuttleInfo"),
        boardQueueSize: Math.min(Math.max(int(fd, "boardQueueSize") ?? group.boardQueueSize, 1), 12),
        suggestionMode: oneOf(fd, "suggestionMode", ["similar", "balanced"] as const, group.suggestionMode),
      })
      .where(eq(groups.id, group.id));
    revalidatePath(`/groups/${group.id}`, "layout");
    return { ok: "已儲存" };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

// ---------- 固定時段（只有團主） ----------

export async function saveSchedule(_: State, fd: FormData): Promise<State> {
  let groupId: string;
  try {
    ({ group: { id: groupId } } = await ctx(gid(fd), "edit_schedules"));
    const parsed = parseScheduleForm(fd);
    const venue = await findOrCreateVenue(parsed.venue.name, parsed.venue.address);
    const scheduleId = str(fd, "scheduleId");
    if (scheduleId) {
      const [row] = await db
        .update(schedules)
        .set({ venueId: venue.id, ...parsed.values })
        .where(and(eq(schedules.id, scheduleId), eq(schedules.groupId, groupId)))
        .returning();
      if (!row) throw new FormError("找不到固定時段");
      // 只影響尚未開放報名的場次
      await syncScheduleToSessions(scheduleId);
    } else {
      const [row] = await db
        .insert(schedules)
        .values({ groupId, venueId: venue.id, ...parsed.values })
        .returning();
      await ensureSessions({ scheduleId: row.id });
    }
  } catch (e) {
    return { error: errorMessage(e) };
  }
  revalidatePath(`/groups/${groupId}`, "layout");
  redirect(`/groups/${groupId}/manage/schedules`);
}

export async function deactivateSchedule(fd: FormData) {
  const { group } = await ctx(gid(fd), "edit_schedules");
  const scheduleId = str(fd, "scheduleId")!;
  await db
    .update(schedules)
    .set({ active: false })
    .where(and(eq(schedules.id, scheduleId), eq(schedules.groupId, group.id)));
  await syncScheduleToSessions(scheduleId);
  revalidatePath(`/groups/${group.id}`, "layout");
}

// ---------- 成員管理 ----------

async function targetMember(groupId: string, memberId: string) {
  const m = await db.query.groupMembers.findFirst({ where: and(eq(groupMembers.id, memberId), eq(groupMembers.groupId, groupId)) });
  if (!m) throw new FormError("找不到成員");
  return m;
}

/** 身分與幹部權限（只有團主） */
export async function setMemberRole(_: State, fd: FormData): Promise<State> {
  try {
    const { group } = await ctx(gid(fd), "set_staff_permissions");
    const m = await targetMember(group.id, str(fd, "memberId")!);
    if (m.role === "owner") throw new FormError("團主身分請用「轉讓團主」變更");
    const role = oneOf(fd, "role", ["staff", "member", "external"] as const, m.role as "member");
    const permissions = role === "staff" ? fd.getAll("permissions").map(String).filter(isStaffPermission) : [];
    await db.update(groupMembers).set({ role, permissions }).where(eq(groupMembers.id, m.id));
    revalidatePath(`/groups/${group.id}/manage/members`);
    return { ok: "已更新身分" };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

/** 團內等級（需「編輯成員等級」權限） */
export async function setMemberLevel(_: State, fd: FormData): Promise<State> {
  try {
    const { group } = await ctx(gid(fd), "edit_member_level");
    const m = await targetMember(group.id, str(fd, "memberId")!);
    const level = int(fd, "groupLevel");
    if (level != null && !isValidLevel(level)) throw new FormError("等級不正確");
    await db.update(groupMembers).set({ groupLevel: level }).where(eq(groupMembers.id, m.id));
    revalidatePath(`/groups/${group.id}/manage/members`);
    return { ok: "已更新等級" };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

/** 收費方式、已繳至、團主備註（需「標記付款」權限） */
export async function setMemberBilling(_: State, fd: FormData): Promise<State> {
  try {
    const { group } = await ctx(gid(fd), "mark_payment");
    const m = await targetMember(group.id, str(fd, "memberId")!);
    await db
      .update(groupMembers)
      .set({
        billing: oneOf(fd, "billing", ["per_session", "none"] as const, m.billing),
        paidUntil: str(fd, "paidUntil"),
        ownerNote: str(fd, "ownerNote"),
      })
      .where(eq(groupMembers.id, m.id));
    revalidatePath(`/groups/${group.id}/manage/members`);
    return { ok: "已儲存" };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

/** 固定成員（依時段分別設定，只有團主） */
export async function setFixedMember(_: State, fd: FormData): Promise<State> {
  try {
    const { group } = await ctx(gid(fd), "edit_schedules");
    const m = await targetMember(group.id, str(fd, "memberId")!);
    const groupSchedules = await db.query.schedules.findMany({ where: eq(schedules.groupId, group.id) });
    const wanted = new Set(fd.getAll("scheduleIds").map(String));
    for (const s of groupSchedules) {
      const isFixed = await db.query.fixedMembers.findFirst({
        where: and(eq(fixedMembers.scheduleId, s.id), eq(fixedMembers.userId, m.userId)),
      });
      if (wanted.has(s.id) && !isFixed) {
        await db.insert(fixedMembers).values({ scheduleId: s.id, userId: m.userId });
        const future = await db
          .select({ id: sessions.id })
          .from(sessions)
          .where(and(eq(sessions.scheduleId, s.id), gt(sessions.startsAt, new Date()), eq(sessions.status, "scheduled")));
        for (const f of future) await db.transaction((tx) => seatFixedMembers(tx, f.id));
      } else if (!wanted.has(s.id) && isFixed) {
        await removeFixedMember(s.id, m.userId);
      }
    }
    revalidatePath(`/groups/${group.id}/manage/members`);
    return { ok: "已更新固定成員" };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

// ---------- 邀請連結 ----------

export async function updateInvite(_: State, fd: FormData): Promise<State> {
  try {
    const { group } = await ctx(gid(fd), "create_invite");
    const days = int(fd, "expiresDays");
    await db
      .update(groups)
      .set({
        // 重設會讓舊連結失效
        inviteToken: bool(fd, "reset") || !group.inviteToken ? newInviteToken() : group.inviteToken,
        inviteExpiresAt: days ? new Date(Date.now() + days * 86_400_000) : null,
        inviteMaxUses: int(fd, "maxUses"),
        inviteUses: bool(fd, "reset") ? 0 : group.inviteUses,
      })
      .where(eq(groups.id, group.id));
    revalidatePath(`/groups/${group.id}/manage/settings`);
    return { ok: bool(fd, "reset") ? "已重設，舊連結失效" : "已更新" };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function joinByToken(fd: FormData) {
  const me = await actor();
  const token = str(fd, "token")!;
  const group = await db.query.groups.findFirst({ where: eq(groups.inviteToken, token) });
  if (!group || group.dissolvedAt) redirect(`/join/${token}?error=invalid`);
  const existing = await membershipOf(group.id, me.id);
  if (existing && existing.role !== "external") redirect(`/groups/${group.id}`);
  if (group.inviteExpiresAt && group.inviteExpiresAt < new Date()) redirect(`/join/${token}?error=expired`);
  // 用次數上限保護：用條件式更新避免同時加入超過上限
  const [ok] = await db
    .update(groups)
    .set({ inviteUses: sql`${groups.inviteUses} + 1` })
    .where(
      and(
        eq(groups.id, group.id),
        sql`(${groups.inviteMaxUses} is null or ${groups.inviteUses} < ${groups.inviteMaxUses})`,
      ),
    )
    .returning();
  if (!ok) redirect(`/join/${token}?error=full`);
  if (existing) await db.update(groupMembers).set({ role: "member" }).where(eq(groupMembers.id, existing.id));
  else await db.insert(groupMembers).values({ groupId: group.id, userId: me.id, role: "member" });
  redirect(`/groups/${group.id}?joined=1`);
}

// ---------- 轉讓團主、解散 ----------

export async function requestTransfer(_: State, fd: FormData): Promise<State> {
  try {
    const { group, me } = await ctx(gid(fd), "transfer_owner");
    const target = await targetMember(group.id, str(fd, "memberId")!);
    if (target.userId === me.id) throw new FormError("不能轉讓給自己");
    if (target.role === "external") throw new FormError("只能轉讓給團內成員");
    await db.update(groups).set({ pendingOwnerId: target.userId }).where(eq(groups.id, group.id));
    await notify({
      userIds: [target.userId],
      type: "owner_transfer",
      title: `${me.nickname} 想把「${group.name}」的團主轉讓給你`,
      body: "按下接受後才會完成轉讓。",
      link: `/groups/${group.id}`,
    });
    revalidatePath(`/groups/${group.id}`, "layout");
    return { ok: "已送出，對方接受後完成轉讓" };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function cancelTransfer(fd: FormData) {
  const { group } = await ctx(gid(fd), "transfer_owner");
  await db.update(groups).set({ pendingOwnerId: null }).where(eq(groups.id, group.id));
  revalidatePath(`/groups/${group.id}`, "layout");
}

export async function respondTransfer(fd: FormData) {
  const me = await actor();
  const groupId = gid(fd);
  const accept = bool(fd, "accept");
  await db.transaction(async (tx) => {
    const [group] = await tx.select().from(groups).where(eq(groups.id, groupId)).for("update");
    if (!group || group.pendingOwnerId !== me.id) throw new FormError("沒有待接受的轉讓");
    if (!accept) {
      await tx.update(groups).set({ pendingOwnerId: null }).where(eq(groups.id, groupId));
      return;
    }
    // 原團主轉為一般成員，新團主可自行把他設為幹部
    await tx
      .update(groupMembers)
      .set({ role: "member", permissions: [] })
      .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, group.ownerId)));
    await tx
      .update(groupMembers)
      .set({ role: "owner", permissions: [] })
      .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, me.id)));
    await tx.update(groups).set({ ownerId: me.id, pendingOwnerId: null }).where(eq(groups.id, groupId));
  });
  revalidatePath(`/groups/${groupId}`, "layout");
}

export async function dissolveGroup(fd: FormData) {
  const { group } = await ctx(gid(fd), "dissolve");
  if (str(fd, "confirmName") !== group.name) redirect(`/groups/${group.id}/manage/settings?error=dissolve_name`);
  await db.update(groups).set({ dissolvedAt: new Date(), inviteToken: null }).where(eq(groups.id, group.id));
  await db
    .update(sessions)
    .set({ status: "cancelled" })
    .where(and(eq(sessions.groupId, group.id), gt(sessions.startsAt, new Date()), eq(sessions.status, "scheduled")));
  redirect("/groups");
}

// ---------- 加開一場 ----------

export async function addExtraSession(_: State, fd: FormData): Promise<State> {
  let sessionId: string;
  try {
    const { group } = await ctx(gid(fd), "adjust_session");
    const date = str(fd, "date");
    const startTime = str(fd, "startTime");
    const endTime = str(fd, "endTime");
    if (!date || !startTime || !endTime) throw new FormError("請選日期與時間");
    const [y, mo, d] = date.split("-").map(Number);
    const startsAt = fromTaipei(y, mo, d, Math.floor(parseTime(startTime) / 60), parseTime(startTime) % 60);
    let endsAt = fromTaipei(y, mo, d, Math.floor(parseTime(endTime) / 60), parseTime(endTime) % 60);
    if (endsAt <= startsAt) endsAt = new Date(endsAt.getTime() + 86_400_000);
    if (startsAt <= new Date()) throw new FormError("時間已經過了");
    const parsed = parseScheduleForm(fd);
    const venue = await findOrCreateVenue(parsed.venue.name, parsed.venue.address);
    const s = await createExtraSession({
      groupId: group.id,
      venueId: venue.id,
      startsAt,
      endsAt,
      courts: parsed.values.courts,
      capacity: parsed.values.capacity,
      feeType: parsed.values.feeType,
      feeAmount: parsed.values.feeAmount,
      feeMale: parsed.values.feeMale,
      feeFemale: parsed.values.feeFemale,
      feeNote: parsed.values.feeNote,
      cancelDeadlineHours: parsed.values.cancelDeadlineHours,
      levelMin: parsed.values.levelMin,
      levelMax: parsed.values.levelMax,
      waitlistMode: parsed.values.waitlistMode,
    });
    sessionId = s.id;
  } catch (e) {
    return { error: errorMessage(e) };
  }
  redirect(`/sessions/${sessionId}`);
}
