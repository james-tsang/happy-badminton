import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import SubmitButton from "@/components/SubmitButton";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { requireUser } from "@/lib/server/current-user";
import { formatDateTime } from "@/lib/time";
import { markAllRead } from "../me/actions";

export const metadata = { title: "通知" };

export default async function NotificationsPage() {
  const me = await requireUser("/notifications");
  const list = await db.select().from(notifications).where(eq(notifications.userId, me.id)).orderBy(desc(notifications.createdAt)).limit(100);
  const unread = list.some((n) => !n.readAt);
  return (
    <main className="page">
      <div className="page-head">
        <h1>通知</h1>
        {unread && (
          <form action={markAllRead}>
            <SubmitButton className="btn small secondary">全部已讀</SubmitButton>
          </form>
        )}
      </div>
      {list.length ? (
        <div className="list">
          {list.map((n) => {
            const body = (
              <div className="grow">
                <div style={{ fontWeight: n.readAt ? 400 : 700 }}>{n.title}</div>
                {n.body && <div className="small muted">{n.body}</div>}
                <div className="small muted">{formatDateTime(n.createdAt)}</div>
              </div>
            );
            return n.link ? (
              <Link key={n.id} href={n.link}>
                {!n.readAt && <span className="chip warn">新</span>}
                {body}
              </Link>
            ) : (
              <div key={n.id}>{body}</div>
            );
          })}
        </div>
      ) : (
        <div className="card empty">還沒有通知</div>
      )}
    </main>
  );
}
