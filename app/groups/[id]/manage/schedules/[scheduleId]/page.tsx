import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import ActionForm from "@/components/ActionForm";
import FormTabs from "@/components/FormTabs";
import { scheduleTabs, type ScheduleDefaults } from "@/components/ScheduleFields";
import SubmitButton from "@/components/SubmitButton";
import { db } from "@/db";
import { schedules, venues } from "@/db/schema";
import { saveSchedule } from "@/app/groups/actions";
import { requireManage } from "../../guard";

export const metadata = { title: "編輯固定時段" };

export default async function ScheduleEditPage({ params }: { params: Promise<{ id: string; scheduleId: string }> }) {
  const { id, scheduleId } = await params;
  await requireManage(id, "edit_schedules");
  const isNew = scheduleId === "new";
  let defaults: ScheduleDefaults = {};
  if (!isNew) {
    const [row] = await db
      .select({ s: schedules, v: venues })
      .from(schedules)
      .innerJoin(venues, eq(venues.id, schedules.venueId))
      .where(and(eq(schedules.id, scheduleId), eq(schedules.groupId, id)));
    if (!row) notFound();
    defaults = { ...row.s, venueName: row.v.name, venueAddress: row.v.address };
  }
  return (
    <main className="page">
      <Link href={`/groups/${id}/manage/schedules`} className="back">
        ‹ 固定時段
      </Link>
      <h1>{isNew ? "新增固定時段" : "編輯固定時段"}</h1>
      <ActionForm action={saveSchedule} className="stack">
        <input type="hidden" name="groupId" value={id} />
        {!isNew && <input type="hidden" name="scheduleId" value={scheduleId} />}
        <FormTabs tabs={scheduleTabs({ d: defaults })} footer={<SubmitButton className="btn">儲存</SubmitButton>} />
      </ActionForm>
    </main>
  );
}
