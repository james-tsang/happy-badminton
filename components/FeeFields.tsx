"use client";

import { useState } from "react";
import { FEE_TYPES, FEE_TYPE_LABEL, type Fee, type FeeType } from "@/lib/schedule";

function Money({ name, label, hint, value }: { name: string; label: string; hint?: string; value: number | null | undefined }) {
  return (
    <label className="field">
      <span>{label}</span>
      {hint && <span className="hint">{hint}</span>}
      <input className="input" type="number" inputMode="numeric" name={name} min={0} defaultValue={value ?? ""} placeholder="可留空" />
    </label>
  );
}

/** 收費欄位：依收費方式只顯示用得到的欄位 */
export default function FeeFields({ d = {} }: { d?: Partial<Fee> }) {
  const [type, setType] = useState<FeeType>(d.feeType ?? "flat");
  return (
    <div className="stack">
      <label className="field">
        <span>收費方式</span>
        <select className="input" name="feeType" value={type} onChange={(e) => setType(e.target.value as FeeType)}>
          {FEE_TYPES.map((t) => (
            <option key={t} value={t}>
              {FEE_TYPE_LABEL[t]}
            </option>
          ))}
        </select>
      </label>

      {type === "flat" && <Money name="feeAmount" label="臨打費（每人）" value={d.feeAmount} />}

      {type === "by_sex" && (
        <div className="grid-2">
          <Money name="feeMale" label="男生" value={d.feeMale} />
          <Money name="feeFemale" label="女生" value={d.feeFemale} />
        </div>
      )}

      {type === "split" && (
        <>
          <p className="small muted">填總額，系統依當場正取人數估算每人多少。還不確定可以先留空。</p>
          <div className="grid-2">
            <Money name="feeCourt" label="場地費（總額）" value={d.feeCourt} />
            <Money name="feeShuttle" label="球費（總額）" value={d.feeShuttle} />
          </div>
        </>
      )}

      {type === "court_own_shuttle" && (
        <>
          <div className="grid-2">
            <Money name="feeCourt" label="場地費（每人）" value={d.feeCourt} />
            <label className="field">
              <span>每人自備幾顆球</span>
              <input className="input" type="number" inputMode="numeric" name="shuttleCount" min={0} max={50} defaultValue={d.shuttleCount ?? ""} placeholder="可留空" />
            </label>
          </div>
          <label className="field">
            <span>球的等級</span>
            <input className="input" name="shuttleGrade" maxLength={40} defaultValue={d.shuttleGrade ?? ""} placeholder="例如：RSL 4 號、比賽級以上" />
          </label>
        </>
      )}

      {type === "other" && (
        <label className="field">
          <span>收費說明</span>
          <input className="input" name="feeNote" maxLength={100} defaultValue={d.feeNote ?? ""} placeholder="例如：季繳 1500，臨打 300" />
        </label>
      )}
    </div>
  );
}
