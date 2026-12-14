"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { signIn, signOut } from "@/auth";
import { db } from "@/db";
import { authIdentities, groupCreationCodes, users } from "@/db/schema";
import { FormError, errorMessage, int, oneOf, str } from "@/lib/form";
import { isValidLevel } from "@/lib/level";
import { NOTIFICATION_TYPES, PHASE1_LINE_TYPES } from "@/lib/notify";
import { CODE_ALPHABET } from "@/lib/personal-code";
import { LINK_COOKIE, signLink } from "@/lib/server/accounts";
import { actor } from "@/lib/server/current-user";
import { removeAvatars, uploadAvatar } from "@/lib/server/storage";

type State = { error?: string; ok?: string } | null | undefined;
const VIS = ["private", "group_staff", "public"] as const;

export async function saveProfile(_: State, fd: FormData): Promise<State> {
  try {
    const me = await actor();
    const nickname = str(fd, "nickname");
    if (!nickname) throw new FormError("暱稱必填");
    const selfLevel = int(fd, "selfLevel");
    if (!isValidLevel(selfLevel)) throw new FormError("請選自評等級");
    const sex = oneOf(fd, "sex", ["male", "female"] as const, me.sex ?? "male");
    const birthday = str(fd, "birthday");
    if (birthday && !/^\d{4}-\d{2}-\d{2}$/.test(birthday)) throw new FormError("生日格式不正確");
    await db
      .update(users)
      .set({
        nickname: nickname.slice(0, 20),
        selfLevel,
        sex,
        realName: str(fd, "realName"),
        realNameVisibility: oneOf(fd, "realNameVisibility", VIS, "group_staff"),
        phone: str(fd, "phone"),
        birthday,
        birthdayVisibility: oneOf(fd, "birthdayVisibility", VIS, "private"),
        ageVisibility: oneOf(fd, "ageVisibility", VIS, "private"),
        yearsPlaying: int(fd, "yearsPlaying"),
        positions: str(fd, "positions"),
        homeArea: str(fd, "homeArea"),
      })
      .where(eq(users.id, me.id));
    revalidatePath("/me");
    return { ok: "已儲存" };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function uploadAvatarAction(fd: FormData): Promise<{ error?: string; url?: string }> {
  try {
    const me = await actor();
    const file = fd.get("avatar");
    if (!(file instanceof File)) throw new FormError("沒有收到圖片");
    const url = await uploadAvatar(me.id, file);
    await db.update(users).set({ avatarUrl: url }).where(eq(users.id, me.id));
    revalidatePath("/", "layout");
    return { url };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function removeAvatarAction() {
  const me = await actor();
  await removeAvatars(me.id);
  await db.update(users).set({ avatarUrl: null }).where(eq(users.id, me.id));
  revalidatePath("/", "layout");
}

/** 綁定其他登入方式：設定短期 cookie 後走 OAuth，回來時綁到目前帳號 */
export async function linkProvider(fd: FormData) {
  const me = await actor();
  const provider = str(fd, "provider")!;
  (await cookies()).set(LINK_COOKIE, signLink(me.id), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 600, path: "/" });
  await signIn(provider, { redirectTo: "/me?linked=1" });
}

export async function unlinkProvider(fd: FormData) {
  const me = await actor();
  const identityId = str(fd, "identityId")!;
  const all = await db.select().from(authIdentities).where(eq(authIdentities.userId, me.id));
  if (all.length <= 1) redirect("/me?error=last_identity");
  const target = all.find((i) => i.id === identityId);
  if (!target) redirect("/me");
  await db.delete(authIdentities).where(and(eq(authIdentities.id, identityId), eq(authIdentities.userId, me.id)));
  if (target.provider === "line") await db.update(users).set({ lineUserId: null }).where(eq(users.id, me.id));
  revalidatePath("/me");
}

export async function saveNotificationPrefs(_: State, fd: FormData): Promise<State> {
  const me = await actor();
  const prefs: Record<string, { line?: boolean }> = {};
  for (const type of Object.keys(NOTIFICATION_TYPES)) {
    if (PHASE1_LINE_TYPES.has(type as keyof typeof NOTIFICATION_TYPES)) prefs[type] = { line: fd.get(`line_${type}`) === "on" };
  }
  await db.update(users).set({ notificationPrefs: prefs }).where(eq(users.id, me.id));
  return { ok: "已儲存" };
}

/** 申請刪除帳號：30 天反悔期，期滿由排程匿名化 */
export async function requestDeletion(fd: FormData) {
  const me = await actor();
  if (str(fd, "confirm") !== "刪除") redirect("/me?error=delete_confirm");
  await db.update(users).set({ deletionRequestedAt: new Date() }).where(eq(users.id, me.id));
  revalidatePath("/me");
}

export async function cancelDeletion() {
  const me = await actor();
  await db.update(users).set({ deletionRequestedAt: null }).where(eq(users.id, me.id));
  revalidatePath("/me");
}

export async function logoutAction() {
  await signOut({ redirectTo: "/login" });
}

export async function markAllRead() {
  const me = await actor();
  await db.execute(sql`update notifications set read_at = now() where user_id = ${me.id} and read_at is null`);
  revalidatePath("/", "layout");
}

/** 超級管理員：產生開團邀請碼 */
export async function createCreationCode() {
  const me = await actor();
  if (me.platformRole !== "super_admin") redirect("/me");
  let code = "";
  for (let i = 0; i < 8; i++) code += CODE_ALPHABET[randomBytes(1)[0] % CODE_ALPHABET.length];
  await db.insert(groupCreationCodes).values({ code, createdBy: me.id });
  revalidatePath("/admin/codes");
}
