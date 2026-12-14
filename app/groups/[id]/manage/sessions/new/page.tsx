import Link from "next/link";
import ActionForm from "@/components/ActionForm";
import ScheduleFields from "@/components/ScheduleFields";
import SubmitButton from "@/components/SubmitButton";
import { groupSchedules } from "@/lib/server/queries";
import { addExtraSession } from "@/app/groups/actions";
import { requireManage } from "../../guard";

export const metadata = { title: "加開一場" };

export default async function ExtraSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireManage(id, "adjust_session");
  const [first] = await groupSchedules(id);
  const d = first ? { ...first.schedule, venueName: first.venueName, venueAddress: first.venueAddress } : {};
  return (
    <main className="page">
      <Link href={`/groups/${id}/manage`} className="back">
        ‹ 管理
      </Link>
      <h1>加開一場</h1>
      <p className="small muted">加開的場次不屬於任何固定時段，建立後立即開放報名。</p>
      <ActionForm action={addExtraSession}>
        <input type="hidden" name="groupId" value={id} />
        <label className="field">
          <span>日期</span>
          <input className="input" type="date" name="date" required />
        </label>
        <ScheduleFields d={d} extra />
        <SubmitButton className="btn block">建立</SubmitButton>
      </ActionForm>
    </main>
  );
}
