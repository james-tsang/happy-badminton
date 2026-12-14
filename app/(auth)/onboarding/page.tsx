import Link from "next/link";
import ActionForm from "@/components/ActionForm";
import LevelGuide from "@/components/LevelGuide";
import LevelSelect from "@/components/LevelSelect";
import SubmitButton from "@/components/SubmitButton";
import { requireUser } from "@/lib/server/current-user";
import { completeOnboarding } from "../actions";

export const metadata = { title: "基本資料" };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ next?: string; required?: string }> }) {
  const { next = "/", required } = await searchParams;
  const me = await requireUser("/onboarding");
  return (
    <main className="page no-nav">
      <h1>先認識你一下</h1>
      <p className="muted">
        {required ? "報名前需要先填完這三項，幹部排點時才知道怎麼安排。" : "報名前需要填完這三項；現在也可以先跳過。"}
      </p>
      <ActionForm action={completeOnboarding}>
        <input type="hidden" name="next" value={next} />
        <label className="field">
          <span>暱稱</span>
          <span className="hint">排點名牌上顯示的名字</span>
          <input className="input" name="nickname" defaultValue={me.nickname ?? ""} maxLength={20} required />
        </label>
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <span style={{ fontWeight: 700, fontSize: 14 }}>生理性別</span>
          <span className="hint">只有你所屬團的團主與幹部看得到</span>
          <div className="row">
            <label className="check">
              <input type="radio" name="sex" value="male" defaultChecked={me.sex === "male"} required /> 男
            </label>
            <label className="check">
              <input type="radio" name="sex" value="female" defaultChecked={me.sex === "female"} /> 女
            </label>
          </div>
        </fieldset>
        <label className="field">
          <span>自評等級</span>
          <LevelSelect name="selfLevel" defaultValue={me.selfLevel} required />
        </label>
        <LevelGuide />
        <SubmitButton className="btn block">完成</SubmitButton>
      </ActionForm>
      {!required && (
        <Link href={next} className="btn ghost">
          先跳過
        </Link>
      )}
    </main>
  );
}
