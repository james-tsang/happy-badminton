import Link from "next/link";
import { requireUser } from "@/lib/server/current-user";
import { myGroups } from "@/lib/server/queries";

export const metadata = { title: "我的團" };

const ROLE_LABEL = { owner: "團主", staff: "幹部", member: "成員", external: "外部" } as const;

export default async function GroupsPage() {
  const me = await requireUser("/groups");
  const groups = await myGroups(me.id);
  return (
    <main className="page">
      <div className="page-head">
        <h1>我的團</h1>
        <Link href="/groups/new" className="btn small">
          ＋ 開團
        </Link>
      </div>
      {groups.length ? (
        <div className="list">
          {groups.map((g) => (
            <Link key={g.id} href={`/groups/${g.id}`}>
              <div className="grow">
                <div style={{ fontWeight: 700 }}>{g.name}</div>
                {g.visibility === "private" && <div className="small muted">不公開</div>}
              </div>
              <span className={g.role === "owner" || g.role === "staff" ? "chip dark" : "chip"}>{ROLE_LABEL[g.role]}</span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="card empty">還沒有加入任何團。拿到邀請連結後點開就能加入。</div>
      )}
    </main>
  );
}
