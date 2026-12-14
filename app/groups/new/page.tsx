import Link from "next/link";
import ActionForm from "@/components/ActionForm";
import GroupInfoFields from "@/components/GroupInfoFields";
import ScheduleFields from "@/components/ScheduleFields";
import SubmitButton from "@/components/SubmitButton";
import { requireUser } from "@/lib/server/current-user";
import { createGroup } from "../actions";

export const metadata = { title: "開團" };

export default async function NewGroupPage() {
  const me = await requireUser("/groups/new");
  return (
    <main className="page">
      <Link href="/groups" className="back">
        ‹ 我的團
      </Link>
      <h1>開一個團</h1>
      <ActionForm action={createGroup} className="stack">
        {me.platformRole !== "super_admin" && (
          <section className="card">
            <label className="field">
              <span>開團邀請碼</span>
              <span className="hint">目前開團需要邀請碼，請向管理員索取</span>
              <input className="input" name="creationCode" autoCapitalize="characters" required />
            </label>
          </section>
        )}
        <section className="card">
          <h2>團的資料</h2>
          <GroupInfoFields />
        </section>
        <section className="card">
          <h2>固定時段</h2>
          <p className="small muted">之後可以再加其他時段。系統會先產生未來 4 週的場次。</p>
          <ScheduleFields />
        </section>
        <SubmitButton className="btn block">開團</SubmitButton>
      </ActionForm>
    </main>
  );
}
