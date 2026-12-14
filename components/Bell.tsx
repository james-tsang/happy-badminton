import Link from "next/link";
import { unreadCount } from "@/lib/server/queries";

export default async function Bell({ userId }: { userId: string }) {
  const n = await unreadCount(userId);
  return (
    <Link href="/notifications" className="bell" aria-label={n ? `通知（${n} 則未讀）` : "通知"}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
        <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" />
      </svg>
      {n > 0 && <span className="dot">{n > 99 ? "99+" : n}</span>}
    </Link>
  );
}
