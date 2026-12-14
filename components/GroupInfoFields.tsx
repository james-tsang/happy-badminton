import type { Group } from "@/db/schema";

export default function GroupInfoFields({ g }: { g?: Partial<Group> }) {
  return (
    <div className="stack">
      <label className="field">
        <span>團名</span>
        <input className="input" name="name" defaultValue={g?.name ?? ""} maxLength={40} required placeholder="例如：狗團" />
      </label>
      <label className="field">
        <span>介紹</span>
        <textarea className="input" name="intro" defaultValue={g?.intro ?? ""} placeholder="選填" />
      </label>
      <label className="field">
        <span>公開設定</span>
        <select className="input" name="visibility" defaultValue={g?.visibility ?? "public"}>
          <option value="public">公開：任何人都能看到並報名</option>
          <option value="private">不公開：只能透過邀請連結加入</option>
        </select>
      </label>
      <label className="field">
        <span>聯絡方式</span>
        <input className="input" name="contactInfo" defaultValue={g?.contactInfo ?? ""} placeholder="選填，例如 LINE 群組連結" />
      </label>
    </div>
  );
}
