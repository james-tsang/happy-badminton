import Link from "next/link";
import { can } from "@/lib/permissions";
import { requireManage } from "./guard";

export const metadata = { title: "管理" };

export default async function ManagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { group, membership } = await requireManage(id);
  const items = [
    { href: "members", label: "成員管理", desc: "身分、幹部權限、團內等級、備註", show: can(membership, "edit_member_level") || can(membership, "set_staff_permissions") },
    { href: "billing", label: "收費管理", desc: "固定成員、已繳至（每個固定時段統一）", show: can(membership, "mark_payment") },
    { href: "payments", label: "收款", desc: "標記單次臨打的人每一場的付款", show: can(membership, "mark_payment") },
    { href: "schedules", label: "固定時段", desc: "時間、場館、收費、報名規則", show: can(membership, "edit_schedules") },
    { href: "sessions/new", label: "加開一場", desc: "不屬於固定時段的單次場", show: can(membership, "adjust_session") },
    { href: "settings", label: "團設定", desc: "團的資料、邀請連結、排點、轉讓團主", show: can(membership, "edit_group") || can(membership, "create_invite") },
  ].filter((i) => i.show);
  return (
    <main className="page">
      <Link href={`/groups/${id}`} className="back">
        ‹ {group.name}
      </Link>
      <h1>管理</h1>
      <div className="list">
        {items.map((i) => (
          <Link key={i.href} href={`/groups/${id}/manage/${i.href}`}>
            <div className="grow">
              <div style={{ fontWeight: 700 }}>{i.label}</div>
              <div className="small muted">{i.desc}</div>
            </div>
            <span aria-hidden>›</span>
          </Link>
        ))}
      </div>
      <p className="small muted">單一場次的調整、手動遞補、核准程度不符，請到該場次頁面操作。</p>
    </main>
  );
}
