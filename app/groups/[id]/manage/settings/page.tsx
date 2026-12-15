import Link from "next/link";
import { and, asc, eq, ne } from "drizzle-orm";
import ActionForm from "@/components/ActionForm";
import CopyButton from "@/components/CopyButton";
import GroupInfoFields from "@/components/GroupInfoFields";
import SubmitButton from "@/components/SubmitButton";
import { db } from "@/db";
import { groupMembers, users } from "@/db/schema";
import { can } from "@/lib/permissions";
import { formatDateTime } from "@/lib/time";
import { cancelTransfer, dissolveGroup, requestTransfer, updateGroup, updateInvite } from "@/app/groups/actions";
import { requireManage } from "../guard";

export const metadata = { title: "團設定" };

export default async function SettingsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  const { group, membership } = await requireManage(id);
  const isOwner = can(membership, "edit_group");
  const candidates = isOwner
    ? await db
        .select({ id: groupMembers.id, userId: groupMembers.userId, nickname: users.nickname })
        .from(groupMembers)
        .innerJoin(users, eq(users.id, groupMembers.userId))
        .where(and(eq(groupMembers.groupId, id), ne(groupMembers.role, "owner"), ne(groupMembers.role, "external")))
        .orderBy(asc(users.nickname))
    : [];
  const pendingName = group.pendingOwnerId
    ? (await db.query.users.findFirst({ where: eq(users.id, group.pendingOwnerId) }))?.nickname
    : null;
  const inviteUrl = group.inviteToken ? `/join/${group.inviteToken}` : null;

  return (
    <main className="page">
      <Link href={`/groups/${id}/manage`} className="back">
        ‹ 管理
      </Link>
      <h1>團設定</h1>

      {isOwner && (
        <ActionForm action={updateGroup}>
          <h2>團的資料</h2>
          <input type="hidden" name="groupId" value={id} />
          <GroupInfoFields g={group} />
          <details className="advanced">
            <summary>進階設定</summary>
            <div className="stack">
              <label className="field">
                <span>用球資訊</span>
                <input className="input" name="shuttleInfo" defaultValue={group.shuttleInfo ?? ""} placeholder="品牌、型號、球錢是否另計" />
              </label>
              <label className="field">
                <span>排點：預排區組數</span>
                <input className="input" type="number" name="boardQueueSize" min={1} max={12} defaultValue={group.boardQueueSize} />
              </label>
              <label className="field">
                <span>成員自己報到</span>
                <select className="input" name="checkInOpensMinutes" defaultValue={group.checkInOpensMinutes ?? ""}>
                  <option value="15">開打前 15 分鐘開放</option>
                  <option value="30">開打前 30 分鐘開放</option>
                  <option value="60">開打前 1 小時開放</option>
                  <option value="120">開打前 2 小時開放</option>
                  <option value="">隨時都可以報到</option>
                </select>
                <span className="hint">幹部代為簽到不受限制</span>
              </label>
              <label className="field">
                <span>排點建議模式</span>
                <select className="input" name="suggestionMode" defaultValue={group.suggestionMode}>
                  <option value="similar">同程度：程度接近的人排在一起</option>
                  <option value="balanced">平衡：強弱混搭，兩隊實力加總接近</option>
                </select>
              </label>
            </div>
          </details>
          <SubmitButton className="btn block">儲存</SubmitButton>
        </ActionForm>
      )}

      {can(membership, "create_invite") && (
        <ActionForm action={updateInvite}>
          <h2>邀請連結</h2>
          <input type="hidden" name="groupId" value={id} />
          {inviteUrl ? (
            <div className="spread">
              <code className="small" style={{ wordBreak: "break-all" }}>
                {inviteUrl}
              </code>
              <CopyButton text={inviteUrl} />
            </div>
          ) : (
            <p className="muted small">還沒有邀請連結</p>
          )}
          <p className="small muted">
            {group.inviteExpiresAt ? `到 ${formatDateTime(group.inviteExpiresAt)} 失效` : "永久有效"}・
            {group.inviteMaxUses ? `已使用 ${group.inviteUses}／${group.inviteMaxUses} 次` : `已使用 ${group.inviteUses} 次`}
          </p>
          <div className="grid-2">
            <label className="field">
              <span className="small">有效天數（選填）</span>
              <input className="input" type="number" name="expiresDays" min={1} placeholder="永久" />
            </label>
            <label className="field">
              <span className="small">使用次數上限（選填）</span>
              <input className="input" type="number" name="maxUses" min={1} defaultValue={group.inviteMaxUses ?? ""} placeholder="不限" />
            </label>
          </div>
          <div className="row">
            <SubmitButton className="btn small secondary">更新設定</SubmitButton>
            <SubmitButton className="btn small ghost" name="reset" value="1" confirm="重設後舊連結立即失效，確定？">
              重設連結
            </SubmitButton>
          </div>
        </ActionForm>
      )}

      {can(membership, "transfer_owner") && (
        <section className="card">
          <h2>轉讓團主</h2>
          <p className="small muted">對方按下接受後才完成轉讓；你會轉為一般成員。</p>
          {pendingName ? (
            <form action={cancelTransfer} className="spread">
              <input type="hidden" name="groupId" value={id} />
              <span>等待 {pendingName} 接受中</span>
              <SubmitButton className="btn small ghost">取消轉讓</SubmitButton>
            </form>
          ) : (
            <ActionForm action={requestTransfer} className="row">
              <input type="hidden" name="groupId" value={id} />
              <select className="input" name="memberId" required style={{ flex: 1 }}>
                <option value="">選擇成員</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nickname}
                  </option>
                ))}
              </select>
              <SubmitButton className="btn small" confirm="確定要轉讓團主？">
                送出
              </SubmitButton>
            </ActionForm>
          )}
        </section>
      )}

      {can(membership, "dissolve") && (
        <form action={dissolveGroup} className="card">
          <h2 style={{ color: "var(--danger)" }}>解散團</h2>
          <p className="small muted">未來的場次會全部取消，無法復原。請輸入團名確認。</p>
          {error === "dissolve_name" && <p className="notice warn">團名不符</p>}
          <input type="hidden" name="groupId" value={id} />
          <input className="input" name="confirmName" placeholder={group.name} required />
          <SubmitButton className="btn danger" confirm="確定解散？此動作無法復原。">
            解散團
          </SubmitButton>
        </form>
      )}
    </main>
  );
}
