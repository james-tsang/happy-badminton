import Link from "next/link";
import { REG_STATUS_LABEL, type RegStatus } from "@/lib/registration";
import { formatClock, formatDate } from "@/lib/time";

export function RegChip({ status }: { status: RegStatus }) {
  const cls = status === "confirmed" ? "chip ok" : status === "waitlisted" || status === "pending_approval" ? "chip warn" : "chip";
  return <span className={cls}>{REG_STATUS_LABEL[status]}</span>;
}

export default function SessionRow({
  s,
  showGroup = true,
  right,
}: {
  s: { id: string; startsAt: Date; endsAt: Date; groupName: string; venueName: string; status: string };
  showGroup?: boolean;
  right?: React.ReactNode;
}) {
  return (
    <Link href={`/sessions/${s.id}`}>
      <div className="grow">
        <div style={{ fontWeight: 700 }}>
          {formatDate(s.startsAt)} {formatClock(s.startsAt)}–{formatClock(s.endsAt)}
        </div>
        <div className="small muted">
          {showGroup && `${s.groupName}・`}
          {s.venueName}
        </div>
      </div>
      {s.status === "cancelled" ? <span className="chip">已取消</span> : right}
    </Link>
  );
}
