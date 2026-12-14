import Link from "next/link";
import { notFound } from "next/navigation";
import { canSee } from "@/lib/privacy";
import { collectionList, paymentHistory, userNames } from "@/lib/server/payments";
import { formatClock, formatDate, formatDateTime } from "@/lib/time";
import { requireManage } from "../../guard";
import Collection from "./Collection";

export const metadata = { title: "收款" };

const STATUS = { unpaid: "未付", paid: "已付", refunded: "已退款" } as const;

export default async function SessionPaymentsPage({ params }: { params: Promise<{ id: string; sessionId: string }> }) {
  const { id, sessionId } = await params;
  await requireManage(id, "mark_payment");
  const data = await collectionList(sessionId);
  if (!data || data.session.groupId !== id) notFound();
  const history = await paymentHistory(sessionId);
  const names = await userNames(history.map((h) => h.paymentUserId).filter((x): x is string => Boolean(x)));
  const rows = data.list.map((r) => ({
    userId: r.userId!,
    name: r.deletedAt ? "已刪除的使用者" : `${r.nickname ?? "?"}${r.realName && canSee(r.realNameVisibility, "group_staff") ? `（${r.realName}）` : ""}`,
    due: r.due,
    status: r.status,
    method: r.method,
  }));
  return (
    <main className="page">
      <Link href={`/groups/${id}/manage/payments`} className="back">
        ‹ 收款
      </Link>
      <h1>
        {formatDate(data.session.startsAt)} {formatClock(data.session.startsAt)}
      </h1>
      <Collection groupId={id} sessionId={sessionId} rows={rows} />
      {history.length > 0 && (
        <details className="advanced">
          <summary>修改紀錄</summary>
          <ul className="small stack" style={{ paddingLeft: 18, margin: 0 }}>
            {history.map((h, i) => (
              <li key={i}>
                {formatDateTime(h.at)} {h.who}：{names.get(h.paymentUserId ?? "") ?? "?"} {STATUS[h.from]} → {STATUS[h.to]}
              </li>
            ))}
          </ul>
        </details>
      )}
    </main>
  );
}
