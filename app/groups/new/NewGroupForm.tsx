"use client";

import { useState } from "react";
import ActionForm from "@/components/ActionForm";
import FormTabs from "@/components/FormTabs";
import GroupInfoFields from "@/components/GroupInfoFields";
import { scheduleTabs } from "@/components/ScheduleFields";
import SubmitButton from "@/components/SubmitButton";
import { GROUP_TEMPLATE } from "@/lib/group-template";
import { createGroup } from "../actions";

/** 開團表單：分頁填寫，可一鍵填入範例再修改 */
export default function NewGroupForm({ needCode }: { needCode: boolean }) {
  // 換範例時整個表單重新掛載，讓預設值生效
  const [filled, setFilled] = useState<{ key: number; template: typeof GROUP_TEMPLATE | null }>({ key: 0, template: null });
  const [dirty, setDirty] = useState(false);
  const t = filled.template;

  function apply(template: typeof GROUP_TEMPLATE | null) {
    if (dirty && !window.confirm(template ? "用範例覆蓋目前填的內容？" : "清空目前填的內容？")) return;
    setDirty(false);
    setFilled((f) => ({ key: f.key + 1, template }));
  }

  return (
    <ActionForm action={createGroup} className="stack">
      <div className="card soft template-bar">
        <div className="grow">
          <b>不知道怎麼填？</b>
          <p className="small muted">先填入一個實際範例，再照你們團的情況改。</p>
        </div>
        <div className="row">
          <button type="button" className="btn small" onClick={() => apply(GROUP_TEMPLATE)}>
            填入範例
          </button>
          {t && (
            <button type="button" className="btn small ghost" onClick={() => apply(null)}>
              清空
            </button>
          )}
        </div>
      </div>

      {needCode && (
        <section className="card">
          <label className="field">
            <span>開團邀請碼</span>
            <span className="hint">目前開團需要邀請碼，請向管理員索取</span>
            <input className="input" name="creationCode" autoCapitalize="characters" required />
          </label>
        </section>
      )}

      <div onInputCapture={() => setDirty(true)} onChangeCapture={() => setDirty(true)}>
        <FormTabs
          key={filled.key}
          tabs={[
            {
              id: "group",
              label: "團的資料",
              content: <GroupInfoFields g={t?.group} />,
            },
            ...scheduleTabs({ d: t?.schedule }).map((tab) =>
              tab.id === "basics"
                ? {
                    ...tab,
                    content: (
                      <>
                        <p className="small muted">之後可以再加其他時段。系統會先產生未來 4 週的場次。</p>
                        {tab.content}
                      </>
                    ),
                  }
                : tab,
            ),
          ]}
          footer={<SubmitButton className="btn">開團</SubmitButton>}
        />
      </div>
    </ActionForm>
  );
}
