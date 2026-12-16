import Link from "next/link";
import Bell from "@/components/Bell";
import SessionRow, { RegChip } from "@/components/SessionRow";
import { profileComplete, requireUser } from "@/lib/server/current-user";
import { mySessions, todaySessions } from "@/lib/server/queries";
import { formatClock } from "@/lib/time";

export default async function HomePage() {
  const me = await requireUser("/");
  const [today, upcoming] = await Promise.all([todaySessions(me.id), mySessions(me.id, "upcoming")]);
  const next = upcoming.filter((s) => !today.some((t) => t.id === s.id)).slice(0, 5);

  return (
    <main className="page has-split">
      <div className="page-head">
        <div>
          <p className="muted small">嗨，{me.nickname ?? "球友"}</p>
          <h1>今天打球嗎？</h1>
        </div>
        <Bell userId={me.id} />
      </div>

      <div className="split">
        <div className="col">
          {!profileComplete(me) && (
            <Link href="/onboarding" className="notice warn" style={{ textDecoration: "none" }}>
              報名前要先填完暱稱、生理性別、自評等級 ›
            </Link>
          )}

          {today.length > 0 ? (
            today.map((s) => (
              <section key={s.id} className="card accent">
                <span className="chip dark" style={{ alignSelf: "flex-start" }}>
                  今天的場次
                </span>
                <h2>{s.groupName}</h2>
                <p>
                  {formatClock(s.startsAt)}–{formatClock(s.endsAt)}・{s.venueName}・{s.courts} 面場
                </p>
                <div className="row">
                  <Link href={`/sessions/${s.id}/board`} className="btn">
                    打開排點
                  </Link>
                  <Link href={`/sessions/${s.id}`} className="btn secondary">
                    場次資訊
                  </Link>
                </div>
              </section>
            ))
          ) : (
            <section className="card accent">
              <h2>今天沒有場次</h2>
              <p className="small">報名後，當天這裡會出現排點入口。</p>
            </section>
          )}
        </div>
        <div className="col">
          <section className="stack">
            <div className="spread">
              <h2>接下來</h2>
              <Link href="/sessions" className="small muted">
                全部 ›
              </Link>
            </div>
            {next.length ? (
              <div className="list">
                {next.map((s) => (
                  <SessionRow key={s.id} s={s} right={<RegChip status={s.regStatus} />} />
                ))}
              </div>
            ) : (
              <div className="card empty">
                {today.length ? "接下來沒有其他報名的場次。" : "還沒有報名的場次。"}
                <Link href="/groups">去我的團看看</Link>
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
