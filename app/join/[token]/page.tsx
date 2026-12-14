import Link from "next/link";
import { eq } from "drizzle-orm";
import SubmitButton from "@/components/SubmitButton";
import { db } from "@/db";
import { groups } from "@/db/schema";
import { getCurrentUser } from "@/lib/server/current-user";
import { joinByToken } from "@/app/groups/actions";

export const metadata = { title: "加入團" };

const ERRORS: Record<string, string> = {
  invalid: "邀請連結無效，可能已經被重設。",
  expired: "邀請連結已過期。",
  full: "邀請連結已達使用次數上限。",
};

export default async function JoinPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params;
  const { error } = await searchParams;
  const me = await getCurrentUser();
  const group = await db.query.groups.findFirst({ where: eq(groups.inviteToken, token) });

  return (
    <main className="page">
      {error || !group || group.dissolvedAt ? (
        <div className="card empty">{ERRORS[error ?? "invalid"]}</div>
      ) : (
        <section className="card accent">
          <p className="small">你被邀請加入</p>
          <h1>{group.name}</h1>
          {group.intro && <p>{group.intro}</p>}
          {me ? (
            <form action={joinByToken}>
              <input type="hidden" name="token" value={token} />
              <SubmitButton className="btn block">加入</SubmitButton>
            </form>
          ) : (
            <Link href={`/login?next=${encodeURIComponent(`/join/${token}`)}`} className="btn block">
              登入後加入
            </Link>
          )}
        </section>
      )}
    </main>
  );
}
