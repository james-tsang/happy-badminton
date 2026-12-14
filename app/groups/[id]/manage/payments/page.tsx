import Link from "next/link";
import { recentGroupSessions } from "@/lib/server/queries";
import { formatClock, formatDate } from "@/lib/time";
import { requireManage } from "../guard";

export const metadata = { title: "收款" };

export default async function PaymentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireManage(id, "mark_payment");
  const list = await recentGroupSessions(id);
  return (
    <main className="page">
      <Link href={`/groups/${id}/manage`} className="back">
        ‹ 管理
      </Link>
      <h1>收款</h1>
      <p className="small muted">只列單次收費的人；「不需單次收費」的固定成員請到成員管理看「已繳至」。</p>
      <div className="list">
        {list.map((s) => (
          <Link key={s.id} href={`/groups/${id}/manage/payments/${s.id}`}>
            <div className="grow">
              <b>
                {formatDate(s.startsAt)} {formatClock(s.startsAt)}
              </b>
              <div className="small muted">{s.venueName}</div>
            </div>
            <span aria-hidden>›</span>
          </Link>
        ))}
        {!list.length && <p className="empty">還沒有場次</p>}
      </div>
    </main>
  );
}
