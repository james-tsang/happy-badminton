import NextAuth, { CredentialsSignin, type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Facebook from "next-auth/providers/facebook";
import Google from "next-auth/providers/google";
import Line from "next-auth/providers/line";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { authIdentities, users } from "@/db/schema";
import { LINK_COOKIE, createUser, emailTaken, findIdentity, verifyLink, type Provider } from "@/lib/server/accounts";

class EmailNotVerified extends CredentialsSignin {
  code = "email_not_verified";
}

export const devLoginEnabled = process.env.NODE_ENV === "development" && process.env.DEV_LOGIN === "1";

const providers: NextAuthConfig["providers"] = [
  Credentials({
    id: "credentials",
    name: "Email",
    credentials: { email: {}, password: {} },
    async authorize(raw) {
      const email = String(raw?.email ?? "").trim().toLowerCase();
      const password = String(raw?.password ?? "");
      if (!email || !password) return null;
      const identity = await findIdentity("credentials", email);
      if (!identity?.passwordHash) return null;
      if (!(await bcrypt.compare(password, identity.passwordHash))) return null;
      if (!identity.emailVerifiedAt) throw new EmailNotVerified();
      return { id: identity.userId };
    },
  }),
];

if (process.env.AUTH_GOOGLE_ID) providers.push(Google);
// bot_prompt：登入時提示加入官方帳號好友，才收得到候補轉正取通知
if (process.env.AUTH_LINE_ID)
  providers.push(Line({ authorization: { params: { scope: "openid profile email", bot_prompt: "aggressive" } } }));
if (process.env.AUTH_FACEBOOK_ID) providers.push(Facebook);

if (devLoginEnabled) {
  // 開發用：輸入暱稱直接登入（同名即同一人）
  providers.push(
    Credentials({
      id: "dev",
      name: "開發者登入",
      credentials: { name: {} },
      async authorize(raw) {
        const name = String(raw?.name ?? "").trim();
        if (!name) return null;
        const accountId = `dev:${name}`;
        const existing = await findIdentity("credentials", accountId);
        if (existing) return { id: existing.userId };
        const user = await createUser({ nickname: name });
        await db.insert(authIdentities).values({
          userId: user.id,
          provider: "credentials",
          providerAccountId: accountId,
          emailVerifiedAt: new Date(),
        });
        return { id: user.id };
      },
    }),
  );
}

export const oauthProviders = providers
  .map((p) => (typeof p === "function" ? p() : p))
  .filter((p) => p.type === "oidc" || p.type === "oauth")
  .map((p) => p.id as Provider);

/**
 * OAuth 登入時找到或建立會員：
 * - 已綁定 → 登入該會員
 * - 有綁定用 cookie（在「我的 → 登入方式」按下綁定）→ 綁到目前的會員
 * - email 已被其他帳號使用 → 拒絕，提示先用原方式登入再綁定
 * - 否則建立新會員
 */
async function resolveOAuthUser(provider: Provider, accountId: string, profile: { email?: string | null; name?: string | null; image?: string | null }) {
  const identity = await findIdentity(provider, accountId);
  if (identity) return { userId: identity.userId };

  const linkTo = verifyLink((await cookies()).get(LINK_COOKIE)?.value);
  if (linkTo) {
    await db.insert(authIdentities).values({
      userId: linkTo,
      provider,
      providerAccountId: accountId,
      email: profile.email ?? null,
      emailVerifiedAt: profile.email ? new Date() : null,
    });
    if (provider === "line") await db.update(users).set({ lineUserId: accountId }).where(eq(users.id, linkTo));
    return { userId: linkTo };
  }

  if (await emailTaken(profile.email)) return { error: "email_exists" as const };

  const user = await createUser({
    nickname: profile.name,
    email: profile.email,
    avatarUrl: profile.image,
    lineUserId: provider === "line" ? accountId : null,
  });
  await db.insert(authIdentities).values({
    userId: user.id,
    provider,
    providerAccountId: accountId,
    email: profile.email ?? null,
    emailVerifiedAt: profile.email ? new Date() : null,
  });
  return { userId: user.id };
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers,
  session: { strategy: "jwt" },
  pages: { signIn: "/login", error: "/login" },
  trustHost: true,
  callbacks: {
    async signIn({ user, account, profile }) {
      if (!account || account.type === "credentials") return true;
      const result = await resolveOAuthUser(account.provider as Provider, account.providerAccountId, {
        email: profile?.email ?? user.email,
        name: user.name,
        image: user.image,
      });
      if ("error" in result) return `/login?error=${result.error}&provider=${account.provider}`;
      user.id = result.userId;
      return true;
    },
    async jwt({ token, user, account }) {
      if (user?.id && account) token.uid = user.id;
      return token;
    },
    async session({ session, token }) {
      if (token.uid) session.user.id = token.uid as string;
      return session;
    },
  },
});
