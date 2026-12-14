import "server-only";
import { and, eq, isNull, lt } from "drizzle-orm";
import { db } from "@/db";
import { authIdentities, groupMembers, groups, identityFingerprints, users } from "@/db/schema";
import { can } from "@/lib/permissions";
import { addDays, formatDate, taipeiDateString } from "@/lib/time";
import { identityFingerprint } from "./accounts";
import { notify } from "./notifications";
import { removeAvatars } from "./storage";
import { collectionList } from "./payments";
import { ensureSessions, finalizeEndedSessions } from "./sessions";

const DAY = 86_400_000;

/** 刪除帳號：反悔期滿後刪個資、紀錄匿名化，保留登入帳號指紋一年 */
export async function purgeDeletedAccounts(now = new Date()) {
  const due = await db
    .select({ id: users.id })
    .from(users)
    .where(and(lt(users.deletionRequestedAt, new Date(now.getTime() - 30 * DAY)), isNull(users.deletedAt)));
  for (const { id } of due) {
    await db.transaction(async (tx) => {
      const ids = await tx.select().from(authIdentities).where(eq(authIdentities.userId, id));
      if (ids.length)
        await tx
          .insert(identityFingerprints)
          .values(ids.map((i) => ({ fingerprint: identityFingerprint(i.provider, i.providerAccountId), formerUserId: id, expiresAt: new Date(now.getTime() + 365 * DAY) })))
          .onConflictDoNothing();
      await tx.delete(authIdentities).where(eq(authIdentities.userId, id));
      await tx
        .update(users)
        .set({
          nickname: null,
          realName: null,
          phone: null,
          email: null,
          birthday: null,
          avatarUrl: null,
          homeArea: null,
          positions: null,
          lineUserId: null,
          // 代碼欄位不能空，用不可能被搜尋到的值（不在代碼字元集內）
          personalCode: `deleted:${id}`,
          notificationPrefs: {},
          deletedAt: now,
        })
        .where(eq(users.id, id));
    });
  }
  // 頭像檔也是個資，一併刪除（沒設定 Storage 時略過）
  for (const { id } of due) await removeAvatars(id).catch(() => {});
  await db.delete(identityFingerprints).where(lt(identityFingerprints.expiresAt, now));
  return due.length;
}

/** 「已繳至」7 天後到期：通知團主 */
export async function remindPaidUntil(now = new Date()) {
  const target = taipeiDateString(addDays(now, 7));
  const rows = await db
    .select({ groupId: groupMembers.groupId, ownerId: groups.ownerId, groupName: groups.name, nickname: users.nickname })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(and(eq(groupMembers.paidUntil, target), isNull(groups.dissolvedAt)));
  const byGroup = new Map<string, typeof rows>();
  for (const r of rows) byGroup.set(r.groupId, [...(byGroup.get(r.groupId) ?? []), r]);
  for (const [groupId, list] of byGroup)
    await notify({
      userIds: [list[0].ownerId],
      type: "paid_until_expiring",
      title: `${list[0].groupName}：${list.length} 位成員的繳費快到期`,
      body: `${list.map((r) => r.nickname).join("、")} 已繳至 ${target}`,
      link: `/groups/${groupId}/manage/members`,
    });
}

/** 場次結束後列出未標記付款的人，提醒團主檢查（不自動記信用紀錄） */
async function remindUnpaid(sessionIds: string[]) {
  for (const sessionId of sessionIds) {
    const data = await collectionList(sessionId);
    if (!data) continue;
    const unpaid = data.list.filter((r) => r.status === "unpaid");
    if (!unpaid.length) continue;
    const staff = await db.select().from(groupMembers).where(eq(groupMembers.groupId, data.session.groupId));
    await notify({
      userIds: staff.filter((m) => can(m, "mark_payment")).map((m) => m.userId),
      type: "unpaid_after_session",
      title: `${formatDate(data.session.startsAt)} 還有 ${unpaid.length} 人未標記付款`,
      body: unpaid.map((r) => r.nickname ?? "?").join("、"),
      link: `/groups/${data.session.groupId}/manage/payments/${sessionId}`,
    });
  }
}

export async function runDaily(now = new Date()) {
  await ensureSessions({ now });
  const finished = await finalizeEndedSessions(now);
  await remindUnpaid(finished);
  const purged = await purgeDeletedAccounts(now);
  await remindPaidUntil(now);
  return { finished: finished.length, purged };
}

