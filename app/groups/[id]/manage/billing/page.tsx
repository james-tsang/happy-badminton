import Link from "next/link";
import { and, asc, eq, isNull } from "drizzle-orm";
import ActionForm from "@/components/ActionForm";
import SubmitButton from "@/components/SubmitButton";
import { db } from "@/db";
import { fixedMembers, groupMembers, schedules, users } from "@/db/schema";
import { can } from "@/lib/permissions";
import { describeFee } from "@/lib/schedule";
import { groupSchedules } from "@/lib/server/queries";
import { WEEKDAYS } from "@/lib/time";
import { saveScheduleBilling } from "@/app/groups/actions";
import { requireManage } from "../guard";
import MemberPicker from "./MemberPicker";

export const metadata = { title: "收費管理" };

function paidUntilState(paidUntil: string | null) {
  if (!paidUntil) return null;
  const days = (new Date(`${paidUntil}T23:59:59+08:00`).getTime() - Date.now()) / 86_400_000;
  if (days < 0) return { cls: "chip warn", text: "已到期" };
  if (days <= 7) return { cls: "chip warn", text: "快到期" };
  return { cls: "chip ok", text: "繳費中" };
}

export default async function BillingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { membership } = await requireManage(id, "mark_payment");
  const canEditFee = can(membership, "edit_schedules");
  const scheds = await groupSchedules(id);
  const members = await db
    .select({ userId: users.id, name: users.nickname, role: groupMembers.role })
    .from(groupMembers)
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(and(eq(groupMembers.groupId, id), isNull(users.deletedAt)))
    .orderBy(asc(users.nickname));
  const fixed = await db
    .select({ scheduleId: fixedMembers.scheduleId, userId: fixedMembers.userId })
    .from(fixedMembers)
    .innerJoin(schedules, eq(schedules.id, fixedMembers.scheduleId))
    .where(eq(schedules.groupId, id));
  const pickerMembers = members.map((m) => ({ userId: m.userId, name: m.name ?? "?", role: m.role }));

  return (
    <main className="page">
      <Link href={`/groups/${id}/manage`} className="back">
        ‹ 管理
      </Link>
      <h1>收費管理</h1>
      <p className="small muted">
        收費跟著固定時段走。固定成員自動佔用該時段每一場的正取、不列入單次收款，已繳至日期整個時段統一；其他人每場在<Link href={`/groups/${id}/manage/payments`}>收款</Link>標記。
      </p>

      {scheds.map(({ schedule: s, venueName }) => {
        const state = paidUntilState(s.fixedPaidUntil);
        const initial = fixed.filter((f) => f.scheduleId === s.id).map((f) => f.userId);
        return (
          <ActionForm key={s.id} action={saveScheduleBilling}>
            <input type="hidden" name="groupId" value={id} />
            <input type="hidden" name="scheduleId" value={s.id} />
            <div className="spread">
              <h2>
                每週{WEEKDAYS[s.weekday]} {s.startTime.slice(0, 5)}–{s.endTime.slice(0, 5)}
              </h2>
              {state && <span className={state.cls}>{state.text}</span>}
            </div>
            <p className="small muted">{venueName}</p>
            <div className="spread small">
              <span>單次收費：{describeFee(s)}</span>
              {canEditFee && <Link href={`/groups/${id}/manage/schedules/${s.id}`}>改收費方式</Link>}
            </div>
            <label className="field">
              <span>固定成員已繳至</span>
              <input className="input" type="date" name="fixedPaidUntil" defaultValue={s.fixedPaidUntil ?? ""} />
            </label>
            <MemberPicker members={pickerMembers} initial={initial} />
            <SubmitButton className="btn block">儲存</SubmitButton>
          </ActionForm>
        );
      })}
      {!scheds.length && <div className="card empty">還沒有固定時段</div>}
    </main>
  );
}
