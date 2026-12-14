import LevelSelect from "./LevelSelect";
import type { Schedule } from "@/db/schema";
import { WEEKDAYS } from "@/lib/time";

const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

function TimeSelect({ name, defaultValue, allowEmpty }: { name: string; defaultValue?: string | null; allowEmpty?: boolean }) {
  return (
    <select className="input" name={name} defaultValue={defaultValue?.slice(0, 5) ?? ""} required={!allowEmpty}>
      {allowEmpty && <option value="">不設定</option>}
      {TIMES.map((t) => (
        <option key={t}>{t}</option>
      ))}
    </select>
  );
}

function WeekdaySelect({ name, defaultValue, allowEmpty }: { name: string; defaultValue?: number | null; allowEmpty?: boolean }) {
  return (
    <select className="input" name={name} defaultValue={defaultValue ?? ""} required={!allowEmpty}>
      {allowEmpty && <option value="">不設定</option>}
      {WEEKDAYS.map((d, i) => (
        <option key={i} value={i}>
          週{d}
        </option>
      ))}
    </select>
  );
}

type Defaults = Partial<Schedule> & { venueName?: string | null; venueAddress?: string | null };

/** 固定時段表單欄位：基本欄位直接顯示，其餘收在「進階設定」 */
export default function ScheduleFields({ d = {}, extra = false }: { d?: Defaults; extra?: boolean }) {
  const offsets = d.batchOffsets ?? {};
  return (
    <div className="stack">
      <label className="field">
        <span>場館名稱</span>
        <input className="input" name="venueName" defaultValue={d.venueName ?? ""} placeholder="例如：XX 運動中心" required />
      </label>
      <label className="field">
        <span>場館地址</span>
        <input className="input" name="venueAddress" defaultValue={d.venueAddress ?? ""} placeholder="選填" />
      </label>
      <div className="grid-2">
        {extra ? (
          <input type="hidden" name="weekday" value={0} />
        ) : (
          <>
            <label className="field">
              <span>星期</span>
              <WeekdaySelect name="weekday" defaultValue={d.weekday ?? 0} />
            </label>
            <div />
          </>
        )}
        <label className="field">
          <span>開始</span>
          <TimeSelect name="startTime" defaultValue={d.startTime ?? "14:00"} />
        </label>
        <label className="field">
          <span>結束</span>
          <TimeSelect name="endTime" defaultValue={d.endTime ?? "17:00"} />
        </label>
        <label className="field">
          <span>場數</span>
          <input className="input" type="number" name="courts" min={1} max={20} defaultValue={d.courts ?? 2} required />
        </label>
        <label className="field">
          <span>人數</span>
          <input className="input" type="number" name="capacity" min={1} max={200} defaultValue={d.capacity ?? 16} required />
        </label>
      </div>

      <details className="advanced">
        <summary>收費</summary>
        <div className="stack">
          <label className="field">
            <span>收費方式</span>
            <select className="input" name="feeType" defaultValue={d.feeType ?? "flat"}>
              <option value="flat">臨打價（統一價格）</option>
              <option value="by_sex">男女不同價</option>
              <option value="split">場地加球錢均分</option>
              <option value="other">其他</option>
            </select>
          </label>
          <div className="grid-2">
            <label className="field">
              <span>臨打價</span>
              <input className="input" type="number" name="feeAmount" min={0} defaultValue={d.feeAmount ?? ""} />
            </label>
            <div />
            <label className="field">
              <span>男生</span>
              <input className="input" type="number" name="feeMale" min={0} defaultValue={d.feeMale ?? ""} />
            </label>
            <label className="field">
              <span>女生</span>
              <input className="input" type="number" name="feeFemale" min={0} defaultValue={d.feeFemale ?? ""} />
            </label>
          </div>
          <label className="field">
            <span>其他說明</span>
            <input className="input" name="feeNote" defaultValue={d.feeNote ?? ""} />
          </label>
        </div>
      </details>

      <details className="advanced">
        <summary>報名進階設定</summary>
        <div className="stack">
          {!extra && (
            <>
          <p className="small muted">不設定開放時間：場次產生（4 週前）就開放報名。</p>
          <div className="grid-2">
            <label className="field">
              <span>報名開放：星期</span>
              <WeekdaySelect name="openWeekday" defaultValue={d.openWeekday} allowEmpty />
            </label>
            <label className="field">
              <span>時間</span>
              <TimeSelect name="openTime" defaultValue={d.openTime} allowEmpty />
            </label>
          </div>
          <p className="small muted">開放之後最近的下一場開放報名。</p>
          <label className="field">
            <span>分批報名</span>
            <span className="hint">各層級比開放時間晚幾小時，0 或空白表示同時開放（幹部一律最先）</span>
          </label>
          <div className="grid-2">
            <label className="field">
              <span className="small">一般成員晚（小時）</span>
              <input className="input" type="number" name="batchMember" min={0} max={168} defaultValue={offsets.member ? offsets.member / 60 : ""} />
            </label>
            <label className="field">
              <span className="small">外部晚（小時）</span>
              <input className="input" type="number" name="batchExternal" min={0} max={168} defaultValue={offsets.external ? offsets.external / 60 : ""} />
            </label>
          </div>
            </>
          )}
          <label className="field">
            <span>取消截止</span>
            <select className="input" name="cancelDeadlineHours" defaultValue={d.cancelDeadlineHours ?? ""}>
              <option value="">不限制</option>
              <option value="3">開打前 3 小時</option>
              <option value="12">開打前 12 小時</option>
              <option value="24">開打前一天</option>
              <option value="48">開打前兩天</option>
            </select>
          </label>
          <label className="field">
            <span>候補遞補方式</span>
            <select className="input" name="waitlistMode" defaultValue={d.waitlistMode ?? "auto"}>
              <option value="auto">有人取消時自動遞補並通知</option>
              <option value="manual">由幹部手動確認</option>
            </select>
          </label>
          <span style={{ fontWeight: 700, fontSize: 14 }}>程度限制（不符者需幹部核准）</span>
          <div className="grid-2">
            <LevelSelect name="levelMin" defaultValue={d.levelMin} allowEmpty emptyLabel="下限：不限" />
            <LevelSelect name="levelMax" defaultValue={d.levelMax} allowEmpty emptyLabel="上限：不限" />
          </div>
          <label className="check">
            <input type="checkbox" name="beginnerFriendly" defaultChecked={d.beginnerFriendly} /> 新手友善
          </label>
          <label className="check">
            <input type="checkbox" name="genderFriendly" defaultChecked={d.genderFriendly} /> 性別友善
          </label>
        </div>
      </details>
    </div>
  );
}
