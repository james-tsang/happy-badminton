import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { authIdentities, emailTokens, users } from "@/db/schema";
import { generatePersonalCode } from "@/lib/personal-code";

export type Provider = "google" | "line" | "facebook" | "credentials";

export const PROVIDER_LABEL: Record<Provider, string> = {
  google: "Google",
  line: "LINE",
  facebook: "Facebook",
  credentials: "Email + 密碼",
};

/** 建立會員；個人代碼撞號時重試 */
export async function createUser(data: { nickname?: string | null; email?: string | null; avatarUrl?: string | null; lineUserId?: string | null }) {
  for (let i = 0; i < 8; i++) {
    const code = generatePersonalCode();
    const [row] = await db
      .insert(users)
      .values({
        nickname: data.nickname?.slice(0, 20) || null,
        email: data.email ?? null,
        avatarUrl: data.avatarUrl ?? null,
        lineUserId: data.lineUserId ?? null,
        personalCode: code,
        termsAcceptedAt: new Date(),
      })
      .onConflictDoNothing({ target: users.personalCode })
      .returning();
    if (row) return row;
  }
  throw new Error("無法產生個人代碼");
}

export async function findIdentity(provider: Provider, providerAccountId: string) {
  return db.query.authIdentities.findFirst({
    where: and(eq(authIdentities.provider, provider), eq(authIdentities.providerAccountId, providerAccountId)),
  });
}

/** 同一個 email 是否已經屬於某個帳號（不自動合併） */
export async function emailTaken(email: string | null | undefined): Promise<boolean> {
  if (!email) return false;
  const lower = email.toLowerCase();
  const row = await db
    .select({ id: authIdentities.id })
    .from(authIdentities)
    .where(sql`lower(${authIdentities.email}) = ${lower}`)
    .limit(1);
  return row.length > 0;
}

// ---------- 綁定登入方式用的短期簽章 cookie ----------

export const LINK_COOKIE = "hb_link";

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET 未設定");
  return s;
}

export function signLink(userId: string, ttlSeconds = 600): string {
  const payload = `${userId}.${Date.now() + ttlSeconds * 1000}`;
  const mac = createHmac("sha256", secret()).update(payload).digest("base64url");
  return `${payload}.${mac}`;
}

export function verifyLink(value: string | undefined): string | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const [userId, exp, mac] = parts;
  const expected = createHmac("sha256", secret()).update(`${userId}.${exp}`).digest("base64url");
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (Date.now() > Number(exp)) return null;
  return userId;
}

// ---------- Email 驗證、重設密碼 ----------

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function issueEmailToken(identityId: string, purpose: "verify_email" | "reset_password", ttlHours: number) {
  const token = randomBytes(32).toString("base64url");
  await db.insert(emailTokens).values({
    tokenHash: hashToken(token),
    identityId,
    purpose,
    expiresAt: new Date(Date.now() + ttlHours * 3_600_000),
  });
  return token;
}

/** 使用一次性 token；成功回傳 identityId */
export async function consumeEmailToken(token: string, purpose: "verify_email" | "reset_password"): Promise<string | null> {
  const [row] = await db
    .update(emailTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(emailTokens.tokenHash, hashToken(token)),
        eq(emailTokens.purpose, purpose),
        sql`${emailTokens.usedAt} is null`,
        sql`${emailTokens.expiresAt} > now()`,
      ),
    )
    .returning();
  return row?.identityId ?? null;
}

/** 刪除帳號後保留的登入帳號指紋 */
export function identityFingerprint(provider: string, providerAccountId: string) {
  return createHmac("sha256", secret()).update(`${provider}:${providerAccountId.toLowerCase()}`).digest("hex");
}
