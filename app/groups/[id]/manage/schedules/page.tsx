import Link from "next/link";
import SubmitButton from "@/components/SubmitButton";
import { formatLevelRange } from "@/lib/level";
import { describeFee } from "@/lib/schedule";
import { groupSchedules } from "@/lib/server/queries";
import { WEEKDAYS } from "@/lib/time";
import { deactivateSchedule } from "@/app/groups/actions";
import { requireManage } from "../guard";

export const metadata = { title: "固定時段" };

export default async function SchedulesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireManage(id, "edit_schedules");
  const list = await groupSchedules(id);
  return (
    <main className="page">
      <Link href={`/groups/${id}/manage`} className="back">
        ‹ 管理
      </Link>
      <div className="page-head">
        <h1>固定時段</h1>
        <Link href={`/groups/${id}/manage/schedules/new`} className="btn small">
          ＋ 新增
        </Link>
      </div>
      <p className="small muted">修改固定時段只影響尚未開放報名的場次；收費方式例外，會同步到所有還沒開始的場次。已開放的場次要改別的設定，請到場次頁單獨調整。</p>
      {list.map(({ schedule: s, venueName }) => (
        <div key={s.id} className="card">
          <h3>
            每週{WEEKDAYS[s.weekday]} {s.startTime.slice(0, 5)}–{s.endTime.slice(0, 5)}
          </h3>
          <p className="small">
            {venueName}・{s.courts} 面場・{s.capacity} 人・{describeFee(s)}・程度 {formatLevelRange(s.levelMin, s.levelMax)}
          </p>
          <div className="row">
            <Link href={`/groups/${id}/manage/schedules/${s.id}`} className="btn small secondary">
              編輯
            </Link>
            <form action={deactivateSchedule}>
              <input type="hidden" name="groupId" value={id} />
              <input type="hidden" name="scheduleId" value={s.id} />
              <SubmitButton className="btn small ghost" confirm="停用後不再產生新的場次，已開放報名的場次不受影響。確定停用？">
                停用
              </SubmitButton>
            </form>
          </div>
        </div>
      ))}
    </main>
  );
}
