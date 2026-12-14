import Link from "next/link";
import { and, asc, eq, ilike, ne, or } from "drizzle-orm";
import ActionForm from "@/components/ActionForm";
import Avatar from "@/components/Avatar";
import LevelSelect from "@/components/LevelSelect";
import SubmitButton from "@/components/SubmitButton";
import { db } from "@/db";
import { fixedMembers, groupMembers, schedules, users } from "@/db/schema";
import { effectiveLevel } from "@/lib/level";
import { STAFF_PERMISSIONS, can } from "@/lib/permissions";
import { canSee } from "@/lib/privacy";
import { WEEKDAYS } from "@/lib/time";
import { setFixedMember, setMemberBilling, setMemberLevel, setMemberRole } from "@/app/groups/actions";
import { requireManage } from "../guard";

export const metadata = { title: "成員管理" };

const ROLE_LABEL = { owner: "團主", staff: "幹部", member: "一般成員", external: "外部" } as const;

function paidUntilState(paidUntil: string | null) {
  if (!paidUntil) return null;
  const days = (new Date(`${paidUntil}T23:59:59+08:00`).getTime() - Date.now()) / 86_400_000;
  if (days < 0) return { cls: "chip warn", text: `已繳至 ${paidUntil}（已到期）` };
  if (days <= 7) return { cls: "chip warn", text: `已繳至 ${paidUntil}（快到期）` };
  return { cls: "chip", text: `已繳至 ${paidUntil}` };
}

export default async function MembersPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string }> }) {
  const { id } = await params;
  const { q } = await searchParams;
  const { membership } = await requireManage(id);
  const canRole = can(membership, "set_staff_permissions");
  const canLevel = can(membership, "edit_member_level");
  const canBilling = can(membership, "mark_payment");
  const canFixed = can(membership, "edit_schedules");

  const rows = await db
    .select({ m: groupMembers, u: users })
    .from(groupMembers)
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(
      and(
        eq(groupMembers.groupId, id),
        // 真實姓名設為不公開的人，不能用姓名搜到
        q ? or(ilike(users.nickname, `%${q}%`), and(ilike(users.realName, `%${q}%`), ne(users.realNameVisibility, "private"))) : undefined,
      ),
    )
    .orderBy(asc(groupMembers.role), asc(users.nickname));
  const scheds = await db.query.schedules.findMany({ where: and(eq(schedules.groupId, id), eq(schedules.active, true)) });
  const fixed = scheds.length
    ? await db.select().from(fixedMembers).innerJoin(schedules, eq(schedules.id, fixedMembers.scheduleId)).where(eq(schedules.groupId, id))
    : [];
  const fixedOf = (userId: string) => new Set(fixed.filter((f) => f.fixed_members.userId === userId).map((f) => f.fixed_members.scheduleId));

  return (
    <main className="page">
      <Link href={`/groups/${id}/manage`} className="back">
        ‹ 管理
      </Link>
      <h1>成員管理</h1>
      <form className="row" role="search">
        <input className="input" name="q" defaultValue={q} placeholder="搜尋暱稱或姓名" style={{ flex: 1 }} />
        <button className="btn secondary">搜尋</button>
      </form>
      <p className="small muted">共 {rows.length} 人</p>

      <div className="stack">
        {rows.map(({ m, u }) => {
          const level = effectiveLevel(m.groupLevel, u.selfLevel);
          const paid = paidUntilState(m.paidUntil);
          const myFixed = fixedOf(u.id);
          return (
            <details key={m.id} className="card">
              <summary className="row" style={{ cursor: "pointer", listStyle: "none" }}>
                <Avatar name={u.nickname} url={u.avatarUrl} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>
                    {u.deletedAt ? "已刪除的使用者" : u.nickname}
                    {u.realName && canSee(u.realNameVisibility, "group_staff") && <span className="muted small">（{u.realName}）</span>}
                  </div>
                  <div className="row small muted">
                    <span>{level ? `${level} 級` : "未填等級"}</span>
                    {u.sex && <span>{u.sex === "male" ? "男" : "女"}</span>}
                    <span>出席 {m.attendanceCount} 次</span>
                    {myFixed.size > 0 && <span>固定成員</span>}
                    {m.billing === "none" && <span>不需單次收費</span>}
                  </div>
                </div>
                <span className={m.role === "owner" || m.role === "staff" ? "chip dark" : "chip"}>{ROLE_LABEL[m.role]}</span>
              </summary>

              {paid && <span className={paid.cls}>{paid.text}</span>}
              {m.ownerNote && <p className="small notice">備註：{m.ownerNote}</p>}

              {canRole && m.role !== "owner" && (
                <ActionForm action={setMemberRole} className="stack">
                  <input type="hidden" name="groupId" value={id} />
                  <input type="hidden" name="memberId" value={m.id} />
                  <label className="field">
                    <span>身分</span>
                    <select className="input" name="role" defaultValue={m.role}>
                      <option value="staff">幹部</option>
                      <option value="member">一般成員</option>
                      <option value="external">外部</option>
                    </select>
                  </label>
                  <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 0 }}>
                    <legend className="small muted">幹部權限（身分為幹部時才有效）</legend>
                    {Object.entries(STAFF_PERMISSIONS).map(([k, label]) => (
                      <label key={k} className="check small">
                        <input type="checkbox" name="permissions" value={k} defaultChecked={m.permissions.includes(k)} />
                        {label}
                      </label>
                    ))}
                  </fieldset>
                  <SubmitButton className="btn small">儲存身分</SubmitButton>
                </ActionForm>
              )}

              {canLevel && (
                <ActionForm action={setMemberLevel} className="row">
                  <input type="hidden" name="groupId" value={id} />
                  <input type="hidden" name="memberId" value={m.id} />
                  <div style={{ flex: 1 }}>
                    <LevelSelect name="groupLevel" defaultValue={m.groupLevel} allowEmpty emptyLabel={`團內等級：沿用自評（${u.selfLevel ?? "-"}）`} />
                  </div>
                  <SubmitButton className="btn small secondary">儲存等級</SubmitButton>
                </ActionForm>
              )}

              {canBilling && (
                <ActionForm action={setMemberBilling} className="stack">
                  <input type="hidden" name="groupId" value={id} />
                  <input type="hidden" name="memberId" value={m.id} />
                  <div className="grid-2">
                    <label className="field">
                      <span className="small">收費方式</span>
                      <select className="input" name="billing" defaultValue={m.billing}>
                        <option value="per_session">單次收費</option>
                        <option value="none">不需單次收費</option>
                      </select>
                    </label>
                    <label className="field">
                      <span className="small">已繳至</span>
                      <input className="input" type="date" name="paidUntil" defaultValue={m.paidUntil ?? ""} />
                    </label>
                  </div>
                  <label className="field">
                    <span className="small">團主備註（僅團主與幹部可見）</span>
                    <input className="input" name="ownerNote" defaultValue={m.ownerNote ?? ""} />
                  </label>
                  <SubmitButton className="btn small secondary">儲存收費</SubmitButton>
                </ActionForm>
              )}

              {canFixed && scheds.length > 0 && (
                <ActionForm action={setFixedMember} className="stack">
                  <input type="hidden" name="groupId" value={id} />
                  <input type="hidden" name="memberId" value={m.id} />
                  <span className="small" style={{ fontWeight: 700 }}>
                    固定成員（自動佔用該時段每一場的正取）
                  </span>
                  {scheds.map((s) => (
                    <label key={s.id} className="check small">
                      <input type="checkbox" name="scheduleIds" value={s.id} defaultChecked={myFixed.has(s.id)} />
                      每週{WEEKDAYS[s.weekday]} {s.startTime.slice(0, 5)}
                    </label>
                  ))}
                  <SubmitButton className="btn small secondary">儲存固定成員</SubmitButton>
                </ActionForm>
              )}
            </details>
          );
        })}
      </div>
    </main>
  );
}
