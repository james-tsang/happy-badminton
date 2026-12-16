import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import SubmitButton from "@/components/SubmitButton";
import { db } from "@/db";
import { users } from "@/db/schema";
import { formatLevelRange } from "@/lib/level";
import { hasAnyManagePermission } from "@/lib/permissions";
import { describeFee } from "@/lib/schedule";
import { getCurrentUser } from "@/lib/server/current-user";
import { groupWithMembership } from "@/lib/server/groups";
import { groupSchedules, upcomingGroupSessions } from "@/lib/server/queries";
import { WEEKDAYS, formatClock, formatDate } from "@/lib/time";
import { respondTransfer } from "../actions";

export default async function GroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ joined?: string }>;
}) {
  const { id } = await params;
  const { joined } = await searchParams;
  const me = await getCurrentUser();
  const { group, membership } = await groupWithMembership(id, me?.id);
  if (!group || group.dissolvedAt) notFound();

  if (group.visibility === "private" && !membership) {
    return (
      <main className="page">
        <h1>{group.name}</h1>
        <div className="card empty">這是不公開的團，需要透過幹部給的邀請連結加入。</div>
      </main>
    );
  }

  const [scheds, upcoming, owner] = await Promise.all([
    groupSchedules(group.id),
    upcomingGroupSessions(group.id),
    db.query.users.findFirst({ where: eq(users.id, group.ownerId), columns: { nickname: true } }),
  ]);

  return (
    <main className="page has-split">
      <div className="page-head">
        <Link href="/groups" className="back">
          ‹ 我的團
        </Link>
        {hasAnyManagePermission(membership) && (
          <Link href={`/groups/${group.id}/manage`} className="btn small">
            管理
          </Link>
        )}
      </div>

      {joined && <p className="notice ok">已加入 {group.name}！</p>}
      {me && group.pendingOwnerId === me.id && (
        <form action={respondTransfer} className="card accent">
          <input type="hidden" name="groupId" value={group.id} />
          <h2>{owner?.nickname} 想把團主轉讓給你</h2>
          <div className="row">
            <SubmitButton name="accept" value="1">
              接受
            </SubmitButton>
            <SubmitButton className="btn secondary" name="accept" value="0">
              婉拒
            </SubmitButton>
          </div>
        </form>
      )}

      <div className="split">
        <div className="col">
          <section className="card accent">
            <h1>{group.name}</h1>
            <p className="small">團主：{owner?.nickname ?? "—"}</p>
            {group.intro && <p style={{ whiteSpace: "pre-wrap" }}>{group.intro}</p>}
            {group.contactInfo && <p className="small">聯絡方式：{group.contactInfo}</p>}
            {group.shuttleInfo && <p className="small">用球：{group.shuttleInfo}</p>}
          </section>

          <section className="stack">
            <h2>固定時段</h2>
            {scheds.map(({ schedule: s, venueName, venueAddress }) => (
              <div key={s.id} className="card">
                <div className="spread">
                  <h3>
                    每週{WEEKDAYS[s.weekday]} {s.startTime.slice(0, 5)}–{s.endTime.slice(0, 5)}
                  </h3>
                  <span className="chip">
                    {s.courts} 面場・{s.capacity} 人
                  </span>
                </div>
                <p className="small">
                  {venueName}
                  {venueAddress && <span className="muted">（{venueAddress}）</span>}
                </p>
                <div className="row">
                  <span className="chip">程度：{formatLevelRange(s.levelMin, s.levelMax)}</span>
                  <span className="chip">{describeFee(s)}</span>
                  {s.beginnerFriendly && <span className="chip ok">新手友善</span>}
                  {s.genderFriendly && <span className="chip ok">性別友善</span>}
                </div>
                {s.openWeekday != null && s.openTime && (
                  <p className="small muted">
                    每週{WEEKDAYS[s.openWeekday]} {s.openTime.slice(0, 5)} 開放下一場報名
                  </p>
                )}
              </div>
            ))}
            {!scheds.length && <div className="card empty">還沒有固定時段</div>}
          </section>
        </div>
        <div className="col">
          <section className="stack">
            <h2>接下來的場次</h2>
            {upcoming.length ? (
              <div className="list">
                {upcoming.map((s) => {
                  const left = s.capacity - s.confirmed;
                  return (
                    <Link key={s.id} href={`/sessions/${s.id}`}>
                      <div className="grow">
                        <div style={{ fontWeight: 700 }}>
                          {formatDate(s.startsAt)} {formatClock(s.startsAt)}–{formatClock(s.endsAt)}
                        </div>
                        <div className="small muted">{s.venueName}</div>
                      </div>
                      {s.status === "cancelled" ? (
                        <span className="chip">已取消</span>
                      ) : s.registrationOpensAt && s.registrationOpensAt > new Date() ? (
                        <span className="chip">{formatDate(s.registrationOpensAt)} 開放</span>
                      ) : left > 0 ? (
                        <span className="chip ok">剩 {left} 位</span>
                      ) : (
                        <span className="chip warn">候補 {s.waitlisted}</span>
                      )}
                    </Link>
                  );
                })}
              </div>
            ) : (
              <div className="card empty">目前沒有場次</div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
