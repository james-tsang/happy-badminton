import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { auth } from "@/auth";
import { db } from "@/db";
import { groupMembers, users, type User } from "@/db/schema";
import { PermissionError, type Membership } from "@/lib/permissions";

export const getCurrentUser = cache(async (): Promise<User | null> => {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return null;
  const user = await db.query.users.findFirst({ where: eq(users.id, id) });
  if (!user || user.deletedAt) return null;
  return user;
});

export async function requireUser(next?: string): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  return user;
}

/** 第一次報名前必須填完暱稱、生理性別、自評等級 */
export function profileComplete(u: Pick<User, "nickname" | "sex" | "selfLevel">): boolean {
  return Boolean(u.nickname && u.sex && u.selfLevel);
}

/** server action 用：沒登入直接丟錯，不 redirect */
export async function actor(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) throw new PermissionError("請先登入");
  return user;
}

export async function membershipOf(groupId: string, userId: string | null | undefined) {
  if (!userId) return null;
  return (
    (await db.query.groupMembers.findFirst({
      where: and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)),
    })) ?? null
  );
}

export function asMembership(m: { role: Membership["role"]; permissions: string[] } | null): Membership | null {
  return m ? { role: m.role, permissions: m.permissions } : null;
}
