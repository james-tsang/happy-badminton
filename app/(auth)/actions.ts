"use server";

import bcrypt from "bcryptjs";
import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { signIn, signOut } from "@/auth";
import { db } from "@/db";
import { authIdentities, users } from "@/db/schema";
import { isValidLevel } from "@/lib/level";
import { consumeEmailToken, createUser, emailTaken, findIdentity, issueEmailToken } from "@/lib/server/accounts";
import { actor } from "@/lib/server/current-user";
import { appUrl, sendMail } from "@/lib/server/mail";

function safeNext(next: FormDataEntryValue | null): string {
  const n = typeof next === "string" ? next : "";
  return n.startsWith("/") && !n.startsWith("//") ? n : "/";
}

export async function oauthLogin(formData: FormData) {
  const provider = String(formData.get("provider"));
  await signIn(provider, { redirectTo: safeNext(formData.get("next")) });
}

export async function passwordLogin(formData: FormData) {
  const next = safeNext(formData.get("next"));
  try {
    await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirectTo: next,
    });
  } catch (e) {
    if (e instanceof AuthError) {
      const code = (e as AuthError & { code?: string }).code;
      redirect(`/login?error=${code === "email_not_verified" ? "email_not_verified" : "credentials"}&next=${encodeURIComponent(next)}`);
    }
    throw e;
  }
}

export async function devLogin(formData: FormData) {
  await signIn("dev", { name: formData.get("name"), redirectTo: safeNext(formData.get("next")) });
}

export async function logout() {
  await signOut({ redirectTo: "/login" });
}

const signupSchema = z.object({
  email: z.email("Email 格式不正確").transform((s) => s.trim().toLowerCase()),
  password: z.string().min(8, "密碼至少 8 個字元"),
  agree: z.literal("on", { error: "請同意隱私權政策與使用條款" }),
});

async function sendVerification(identityId: string, email: string) {
  const token = await issueEmailToken(identityId, "verify_email", 24);
  await sendMail(email, "黑皮羽球：請驗證你的 Email", `點這個連結完成驗證（24 小時內有效）：\n${appUrl(`/verify-email?token=${token}`)}`);
}

export async function signup(_: unknown, formData: FormData) {
  const parsed = signupSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { email, password } = parsed.data;
  if (await emailTaken(email))
    return { error: "這個 Email 已經有帳號了。請用原本的方式登入，再到「我的 → 登入方式」綁定。" };

  const user = await createUser({ email });
  const [identity] = await db
    .insert(authIdentities)
    .values({
      userId: user.id,
      provider: "credentials",
      providerAccountId: email,
      email,
      passwordHash: await bcrypt.hash(password, 12),
    })
    .returning();
  await sendVerification(identity.id, email);
  redirect(`/verify-email?sent=${encodeURIComponent(email)}`);
}

export async function resendVerification(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const identity = await findIdentity("credentials", email);
  if (identity && !identity.emailVerifiedAt) await sendVerification(identity.id, email);
  redirect(`/verify-email?sent=${encodeURIComponent(email)}`);
}

export async function verifyEmail(token: string) {
  const identityId = await consumeEmailToken(token, "verify_email");
  if (!identityId) return false;
  await db.update(authIdentities).set({ emailVerifiedAt: new Date() }).where(eq(authIdentities.id, identityId));
  return true;
}

export async function requestPasswordReset(_: unknown, formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const identity = await findIdentity("credentials", email);
  if (identity) {
    const token = await issueEmailToken(identity.id, "reset_password", 1);
    await sendMail(email, "黑皮羽球：重設密碼", `點這個連結重設密碼（1 小時內有效）：\n${appUrl(`/reset-password?token=${token}`)}`);
  }
  // 不透露 email 是否存在
  return { done: true };
}

export async function resetPassword(_: unknown, formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  if (password.length < 8) return { error: "密碼至少 8 個字元" };
  const identityId = await consumeEmailToken(token, "reset_password");
  if (!identityId) return { error: "連結已失效，請重新申請" };
  await db
    .update(authIdentities)
    // 能收到重設信就代表 email 是本人的
    .set({ passwordHash: await bcrypt.hash(password, 12), emailVerifiedAt: new Date() })
    .where(eq(authIdentities.id, identityId));
  redirect("/login?reset=1");
}

const profileSchema = z.object({
  nickname: z.string().trim().min(1, "請填暱稱").max(20, "暱稱最多 20 字"),
  sex: z.enum(["male", "female"], { error: "請選生理性別" }),
  selfLevel: z.coerce.number().refine(isValidLevel, "請選自評等級"),
});

export async function completeOnboarding(_: unknown, formData: FormData) {
  const me = await actor();
  const parsed = profileSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await db.update(users).set(parsed.data).where(eq(users.id, me.id));
  redirect(safeNext(formData.get("next")));
}
