import Link from "next/link";
import SessionRow, { RegChip } from "@/components/SessionRow";
import { requireUser } from "@/lib/server/current-user";
import { mySessions } from "@/lib/server/queries";

export const metadata = { title: "場次" };

export default async function SessionsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const past = tab === "past";
  const me = await requireUser("/sessions");
  const list = await mySessions(me.id, past ? "past" : "upcoming");
  return (
    <main className="page">
      <h1>我的場次</h1>
      <nav className="segmented" aria-label="篩選">
        <Link href="/sessions" aria-current={!past ? "page" : undefined}>
          接下來
        </Link>
        <Link href="/sessions?tab=past" aria-current={past ? "page" : undefined}>
          過去
        </Link>
      </nav>
      {list.length ? (
        <div className="list">
          {list.map((s) => (
            <SessionRow key={s.id} s={s} right={<RegChip status={s.regStatus} />} />
          ))}
        </div>
      ) : (
        <div className="card empty">{past ? "還沒有打過的場次" : "還沒有報名的場次"}</div>
      )}
    </main>
  );
}
