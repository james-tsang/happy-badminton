"use client";

import { useMemo, useState } from "react";

type Member = { userId: string; name: string; role: string };

/** 固定成員批次勾選：全選、全不選、搜尋 */
export default function MemberPicker({ members, initial }: { members: Member[]; initial: string[] }) {
  const [picked, setPicked] = useState(() => new Set(initial));
  const [q, setQ] = useState("");
  const shown = useMemo(() => members.filter((m) => !q || m.name.includes(q)), [members, q]);
  const set = (ids: string[], on: boolean) => {
    const next = new Set(picked);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setPicked(next);
  };
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="spread">
        <b className="small">固定成員（{picked.size} 位）</b>
        <div className="row">
          <button type="button" className="btn small ghost" onClick={() => set(shown.map((m) => m.userId), true)}>
            全選
          </button>
          <button type="button" className="btn small ghost" onClick={() => set(shown.map((m) => m.userId), false)}>
            全不選
          </button>
        </div>
      </div>
      {members.length > 8 && <input className="input" placeholder="搜尋暱稱" value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="list" style={{ background: "var(--soft)", maxHeight: 320, overflowY: "auto" }}>
        {shown.map((m) => (
          <label key={m.userId} style={{ cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={picked.has(m.userId)}
              onChange={(e) => set([m.userId], e.target.checked)}
              style={{ width: 22, height: 22 }}
            />
            <span className="grow">{m.name}</span>
            {m.role === "external" && <span className="small muted">外部</span>}
          </label>
        ))}
        {!shown.length && <p className="empty">沒有符合的成員</p>}
      </div>
      {/* 表單送出用：只送勾選的人（包含被搜尋篩掉、看不到的） */}
      {[...picked].map((id) => (
        <input key={id} type="hidden" name="userIds" value={id} />
      ))}
    </div>
  );
}
