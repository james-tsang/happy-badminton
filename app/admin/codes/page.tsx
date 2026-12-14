import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import SubmitButton from "@/components/SubmitButton";
import { db } from "@/db";
import { groupCreationCodes, users } from "@/db/schema";
import { requireUser } from "@/lib/server/current-user";
import { formatDateTime } from "@/lib/time";
import { createCreationCode } from "@/app/me/actions";

export const metadata = { title: "開團邀請碼" };

export default async function CodesPage() {
  const me = await requireUser("/admin/codes");
  if (me.platformRole !== "super_admin") notFound();
  const usedBy = alias(users, "used_by_user");
  const codes = await db
    .select({ code: groupCreationCodes.code, createdAt: groupCreationCodes.createdAt, usedAt: groupCreationCodes.usedAt, usedBy: usedBy.nickname })
    .from(groupCreationCodes)
    .leftJoin(usedBy, eq(usedBy.id, groupCreationCodes.usedBy))
    .orderBy(desc(groupCreationCodes.createdAt))
    .limit(100);
  return (
    <main className="page">
      <Link href="/me" className="back">
        ‹ 我的
      </Link>
      <h1>開團邀請碼</h1>
      <p className="small muted">每組邀請碼可以開一個團。之後公開給所有人開團時，取消這個限制即可。</p>
      <form action={createCreationCode}>
        <SubmitButton className="btn">產生一組邀請碼</SubmitButton>
      </form>
      <div className="list">
        {codes.map((c) => (
          <div key={c.code}>
            <b className="grow" style={{ letterSpacing: 2 }}>
              {c.code}
            </b>
            {c.usedAt ? (
              <span className="small muted">
                {c.usedBy} 於 {formatDateTime(c.usedAt)} 使用
              </span>
            ) : (
              <span className="chip ok">未使用</span>
            )}
          </div>
        ))}
        {!codes.length && <p className="empty">還沒有邀請碼</p>}
      </div>
    </main>
  );
}
