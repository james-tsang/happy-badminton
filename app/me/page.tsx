import Link from "next/link";
import { LATEST_VERSION } from "@/lib/changelog";
import { eq } from "drizzle-orm";
import { oauthProviders } from "@/auth";
import ActionForm from "@/components/ActionForm";
import AvatarPicker from "@/components/AvatarPicker";
import Bell from "@/components/Bell";
import LevelGuide from "@/components/LevelGuide";
import LevelSelect from "@/components/LevelSelect";
import SubmitButton from "@/components/SubmitButton";
import { db } from "@/db";
import { authIdentities } from "@/db/schema";
import { NOTIFICATION_TYPES, PHASE1_LINE_TYPES } from "@/lib/notify";
import { PROVIDER_LABEL, type Provider } from "@/lib/server/accounts";
import { requireUser } from "@/lib/server/current-user";
import { formatDate } from "@/lib/time";
import { cancelDeletion, linkProvider, logoutAction, requestDeletion, saveNotificationPrefs, saveProfile, unlinkProvider } from "./actions";

export const metadata = { title: "我的" };

const VIS_OPTIONS = (
  <>
    <option value="private">不公開</option>
    <option value="group_staff">所屬團的團主與幹部</option>
    <option value="public">所有人</option>
  </>
);

const ERRORS: Record<string, string> = {
  last_identity: "至少要保留一種登入方式",
  delete_confirm: "請輸入「刪除」確認",
};

export default async function MePage({ searchParams }: { searchParams: Promise<{ error?: string; linked?: string }> }) {
  const sp = await searchParams;
  const me = await requireUser("/me");
  const identities = await db.select().from(authIdentities).where(eq(authIdentities.userId, me.id));
  const linkable = oauthProviders.filter((p) => !identities.some((i) => i.provider === p));
  const deleteAt = me.deletionRequestedAt ? new Date(me.deletionRequestedAt.getTime() + 30 * 86_400_000) : null;

  return (
    <main className="page">
      <div className="page-head">
        <h1>我的</h1>
        <Bell userId={me.id} />
      </div>

      {sp.error && <p className="notice warn">{ERRORS[sp.error] ?? "發生錯誤"}</p>}
      {sp.linked && <p className="notice ok">登入方式已綁定</p>}
      {deleteAt && (
        <form action={cancelDeletion} className="card" style={{ background: "var(--warn-bg)" }}>
          <b style={{ color: "var(--warn)" }}>帳號將於 {formatDate(deleteAt)} 刪除</b>
          <SubmitButton className="btn">取消刪除</SubmitButton>
        </form>
      )}

      <section className="card accent">
        <div className="row" style={{ gap: 12 }}>
          <AvatarPicker name={me.nickname} url={me.avatarUrl} />
        </div>
        <div className="row">
          <div>
            <h2>{me.nickname ?? "（未填暱稱）"}</h2>
            <p className="small">
              個人代碼 <b style={{ letterSpacing: 2 }}>{me.personalCode}</b>
            </p>
          </div>
        </div>
        <p className="small">幹部可以用個人代碼在排點時找到你；代碼只有你自己看得到。</p>
      </section>

      <Link href="/help" className="card soft help-link">
        <div className="spread">
          <b>使用說明</b>
          <span className="small muted">v{LATEST_VERSION} 更新內容 ›</span>
        </div>
      </Link>

      {me.platformRole === "super_admin" && (
        <Link href="/admin/codes" className="btn secondary">
          平台管理：開團邀請碼
        </Link>
      )}

      <ActionForm action={saveProfile}>
        <h2>基本資料</h2>
        <label className="field">
          <span>暱稱</span>
          <input className="input" name="nickname" defaultValue={me.nickname ?? ""} maxLength={20} required />
        </label>
        <div className="grid-2">
          <label className="field">
            <span>生理性別</span>
            <select className="input" name="sex" defaultValue={me.sex ?? ""} required>
              <option value="" disabled>
                請選擇
              </option>
              <option value="male">男</option>
              <option value="female">女</option>
            </select>
          </label>
          <label className="field">
            <span>自評等級</span>
            <LevelSelect name="selfLevel" defaultValue={me.selfLevel} required />
          </label>
        </div>
        <LevelGuide />
        <details className="advanced">
          <summary>更多資料（選填）</summary>
          <div className="stack">
            <label className="field">
              <span>真實姓名</span>
              <input className="input" name="realName" defaultValue={me.realName ?? ""} />
            </label>
            <label className="field">
              <span className="small">真實姓名給誰看</span>
              <select className="input" name="realNameVisibility" defaultValue={me.realNameVisibility}>
                {VIS_OPTIONS}
              </select>
            </label>
            <label className="field">
              <span>手機</span>
              <span className="hint">只有你自己看得到</span>
              <input className="input" name="phone" type="tel" defaultValue={me.phone ?? ""} />
            </label>
            <label className="field">
              <span>生日</span>
              <input className="input" name="birthday" type="date" defaultValue={me.birthday ?? ""} />
            </label>
            <div className="grid-2">
              <label className="field">
                <span className="small">生日給誰看</span>
                <select className="input" name="birthdayVisibility" defaultValue={me.birthdayVisibility}>
                  {VIS_OPTIONS}
                </select>
              </label>
              <label className="field">
                <span className="small">年紀給誰看</span>
                <select className="input" name="ageVisibility" defaultValue={me.ageVisibility}>
                  {VIS_OPTIONS}
                </select>
              </label>
            </div>
            <div className="grid-2">
              <label className="field">
                <span>球齡（年）</span>
                <input className="input" name="yearsPlaying" type="number" min={0} max={80} defaultValue={me.yearsPlaying ?? ""} />
              </label>
              <label className="field">
                <span>擅長位置</span>
                <input className="input" name="positions" defaultValue={me.positions ?? ""} placeholder="前場、後場…" />
              </label>
            </div>
            <label className="field">
              <span>常打地區</span>
              <span className="hint">只有你自己看得到，之後用來推薦附近的團</span>
              <input className="input" name="homeArea" defaultValue={me.homeArea ?? ""} />
            </label>
          </div>
        </details>
        <SubmitButton className="btn block">儲存</SubmitButton>
      </ActionForm>

      <section className="card">
        <h2>登入方式</h2>
        <div className="list" style={{ background: "var(--soft)" }}>
          {identities.map((i) => (
            <form key={i.id} action={unlinkProvider}>
              <input type="hidden" name="identityId" value={i.id} />
              <span className="grow">
                {PROVIDER_LABEL[i.provider as Provider]}
                {i.email && <span className="small muted">　{i.email}</span>}
              </span>
              {identities.length > 1 && (
                <SubmitButton className="btn small ghost" confirm="確定解除這個登入方式？">
                  解除
                </SubmitButton>
              )}
            </form>
          ))}
        </div>
        {linkable.map((p) => (
          <form key={p} action={linkProvider}>
            <input type="hidden" name="provider" value={p} />
            <SubmitButton className="btn block secondary">綁定 {PROVIDER_LABEL[p]}</SubmitButton>
          </form>
        ))}
        {!me.lineUserId && <p className="small muted">綁定 LINE 並加官方帳號好友，候補轉正取時會收到 LINE 通知。</p>}
      </section>

      <ActionForm action={saveNotificationPrefs}>
        <h2>通知</h2>
        <p className="small muted">所有通知都會進站內通知中心。</p>
        {[...PHASE1_LINE_TYPES].map((t) => (
          <label key={t} className="check">
            <input type="checkbox" name={`line_${t}`} defaultChecked={me.notificationPrefs?.[t]?.line !== false} />
            {NOTIFICATION_TYPES[t].label}時發 LINE
          </label>
        ))}
        <SubmitButton className="btn secondary">儲存</SubmitButton>
      </ActionForm>

      <form action={logoutAction}>
        <SubmitButton className="btn block ghost">登出</SubmitButton>
      </form>

      {!deleteAt && (
        <details className="advanced">
          <summary style={{ color: "var(--danger)" }}>刪除帳號</summary>
          <form action={requestDeletion} className="stack">
            <p className="small">
              申請後有 30 天可以反悔。期滿後姓名、手機、Email、生日等個資全部刪除；出席、比賽、繳費紀錄改為匿名，顯示為「已刪除的使用者」。
            </p>
            <input className="input" name="confirm" placeholder="輸入「刪除」確認" required />
            <SubmitButton className="btn danger" confirm="確定申請刪除帳號？">
              申請刪除帳號
            </SubmitButton>
          </form>
        </details>
      )}
    </main>
  );
}
