// 報名、候補與遞補的純函式。資料庫層在交易中鎖住場次後呼叫這些函式，
// 再把回傳的變更寫回去。

export type RegStatus = "confirmed" | "waitlisted" | "on_leave" | "pending_approval" | "cancelled";

export interface Reg {
  id: string;
  userId: string | null;
  status: RegStatus;
  isFixed: boolean;
  queuedAt: Date;
}

export function byQueue(a: Reg, b: Reg): number {
  return a.queuedAt.getTime() - b.queuedAt.getTime() || a.id.localeCompare(b.id);
}

export function confirmedCount(regs: readonly Reg[]): number {
  return regs.filter((r) => r.status === "confirmed").length;
}

export function waitlist(regs: readonly Reg[]): Reg[] {
  return regs.filter((r) => r.status === "waitlisted").sort(byQueue);
}

/** 候補第幾位（1 起算）；不在候補回傳 null */
export function waitlistPosition(regs: readonly Reg[], regId: string): number | null {
  const i = waitlist(regs).findIndex((r) => r.id === regId);
  return i < 0 ? null : i + 1;
}

/** 新報名（或請假回來、核准後）該放到正取還是候補 */
export function placement(regs: readonly Reg[], capacity: number): "confirmed" | "waitlisted" {
  return confirmedCount(regs) < capacity ? "confirmed" : "waitlisted";
}

/**
 * 自動遞補：有空位時依報名順序把候補轉正取。
 * 手動模式不動，回傳空陣列（由幹部手動遞補）。
 * 人數上限調低時不會把已正取的人降回候補。
 */
export function promotions(regs: readonly Reg[], capacity: number, mode: "auto" | "manual"): string[] {
  if (mode === "manual") return [];
  const free = capacity - confirmedCount(regs);
  if (free <= 0) return [];
  return waitlist(regs)
    .slice(0, free)
    .map((r) => r.id);
}

/** 取消截止後取消要標記（之後信用紀錄用） */
export function isLateCancel(now: Date, cancelDeadlineAt: Date | null): boolean {
  return cancelDeadlineAt != null && now > cancelDeadlineAt;
}

/** 固定成員自動佔位：還沒有報名紀錄的固定成員，產生正取 */
export function fixedMemberSeats(fixedUserIds: readonly string[], existing: readonly Reg[]): string[] {
  const have = new Set(existing.map((r) => r.userId));
  return fixedUserIds.filter((u) => !have.has(u));
}

export const REG_STATUS_LABEL: Record<RegStatus, string> = {
  confirmed: "正取",
  waitlisted: "候補",
  on_leave: "請假",
  pending_approval: "待核准",
  cancelled: "已取消",
};
