import { LEVEL_BANDS } from "@/lib/level";

/** 1–18 級下拉選單，依分級分組並附說明 */
export default function LevelSelect({
  name,
  defaultValue,
  required,
  allowEmpty,
  emptyLabel = "請選擇",
}: {
  name: string;
  defaultValue?: number | null;
  required?: boolean;
  allowEmpty?: boolean;
  emptyLabel?: string;
}) {
  return (
    <select className="input" name={name} defaultValue={defaultValue ?? ""} required={required}>
      {(allowEmpty || !defaultValue) && <option value="">{emptyLabel}</option>}
      {LEVEL_BANDS.map((b) => (
        <optgroup key={b.name} label={`${b.name}（${b.min}–${b.max} 級）`}>
          {Array.from({ length: b.max - b.min + 1 }, (_, i) => b.min + i).map((l) => (
            <option key={l} value={l}>
              {l} 級・{b.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
