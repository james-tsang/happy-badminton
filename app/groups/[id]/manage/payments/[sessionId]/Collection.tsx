"use client";

import { useActionState, useState } from "react";
import SubmitButton from "@/components/SubmitButton";
import { markPaymentsAction } from "../actions";

type Row = { userId: string; name: string; due: number | null; status: "unpaid" | "paid" | "refunded"; method: string | null };

const STATUS = { unpaid: "未付", paid: "已付", refunded: "已退款" } as const;
const METHOD: Record<string, string> = { cash: "現金", transfer: "轉帳", line_pay: "LINE Pay", season: "季繳" };

export default function Collection({ groupId, sessionId, rows }: { groupId: string; sessionId: string; rows: Row[] }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [state, action] = useActionState(markPaymentsAction, null);
  const all = picked.size === rows.length && rows.length > 0;
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };
  const paid = rows.filter((r) => r.status === "paid");
  const total = (list: Row[]) => list.reduce((s, r) => s + (r.due ?? 0), 0);

  return (
    <form action={(fd) => { action(fd); setPicked(new Set()); }} className="stack">
      <input type="hidden" name="groupId" value={groupId} />
      <input type="hidden" name="sessionId" value={sessionId} />
      <section className="card accent">
        <div className="spread">
          <span>
            已收 {paid.length}／{rows.length} 人
          </span>
          <b className="stat">${total(paid)}</b>
        </div>
        <p className="small">應收 ${total(rows)}</p>
      </section>

      {state?.error && <p className="notice warn">{state.error}</p>}
      {state?.ok && <p className="notice ok">{state.ok}</p>}

      <div className="list">
        <label>
          <input type="checkbox" checked={all} onChange={() => setPicked(all ? new Set() : new Set(rows.map((r) => r.userId)))} style={{ width: 22, height: 22 }} />
          <b className="grow">全選</b>
        </label>
        {rows.map((r) => (
          <label key={r.userId}>
            <input type="checkbox" name="userIds" value={r.userId} checked={picked.has(r.userId)} onChange={() => toggle(r.userId)} style={{ width: 22, height: 22 }} />
            <span className="grow">{r.name}</span>
            <span className="small">{r.due != null ? `$${r.due}` : "—"}</span>
            <span className={r.status === "paid" ? "chip ok" : r.status === "refunded" ? "chip" : "chip warn"}>
              {STATUS[r.status]}
              {r.status === "paid" && r.method ? `・${METHOD[r.method]}` : ""}
            </span>
          </label>
        ))}
        {!rows.length && <p className="empty">這一場沒有需要收費的人</p>}
      </div>

      <div className="card">
        <label className="field">
          <span>付款方式</span>
          <select className="input" name="method" defaultValue="cash">
            <option value="cash">現金</option>
            <option value="transfer">轉帳</option>
            <option value="line_pay">LINE Pay</option>
            <option value="season">季繳</option>
          </select>
        </label>
        <div className="row">
          <SubmitButton name="status" value="paid" disabled={!picked.size}>
            標記已付（{picked.size}）
          </SubmitButton>
          <SubmitButton name="status" value="unpaid" className="btn secondary" disabled={!picked.size}>
            改回未付
          </SubmitButton>
          <SubmitButton name="status" value="refunded" className="btn ghost" disabled={!picked.size}>
            已退款
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}
