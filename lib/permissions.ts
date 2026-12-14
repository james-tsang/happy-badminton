// 團內權限判斷。所有伺服器端動作都經過這裡。

import { UserError } from "./errors";

export type MemberRole = "owner" | "staff" | "member" | "external";

// 團主可逐項開放給幹部的權限
export const STAFF_PERMISSIONS = {
  mark_payment: "標記付款",
  adjust_session: "調整單一場次的場數、人數",
  manage_registrations: "管理報名名單（手動遞補、移除）",
  approve_level: "核准程度不符的報名",
  edit_member_level: "編輯成員的等級與顏色標籤",
  record_credit: "記錄信用紀錄",
  run_board: "當天排點",
  review_join: "審核加入申請",
  create_invite: "產生邀請連結",
  post_announcement: "發布團內公告",
} as const;

export type StaffPermission = keyof typeof STAFF_PERMISSIONS;

// 只有團主能做的事
export type OwnerAction = "edit_group" | "edit_schedules" | "set_staff_permissions" | "transfer_owner" | "dissolve";

export type Action = StaffPermission | OwnerAction;

export interface Membership {
  role: MemberRole;
  permissions: readonly string[];
}

const OWNER_ONLY: ReadonlySet<string> = new Set<OwnerAction>([
  "edit_group",
  "edit_schedules",
  "set_staff_permissions",
  "transfer_owner",
  "dissolve",
]);

export function isStaffPermission(p: string): p is StaffPermission {
  return p in STAFF_PERMISSIONS;
}

export function can(m: Membership | null | undefined, action: Action): boolean {
  if (!m) return false;
  if (m.role === "owner") return true;
  if (OWNER_ONLY.has(action)) return false;
  return m.role === "staff" && m.permissions.includes(action);
}

/** 幹部以上（不論被開放哪些權限） */
export function isStaffOrOwner(m: Membership | null | undefined): boolean {
  return m?.role === "owner" || m?.role === "staff";
}

/** 有任何管理權限，用來決定是否顯示「管理」入口 */
export function hasAnyManagePermission(m: Membership | null | undefined): boolean {
  if (!m) return false;
  if (m.role === "owner") return true;
  return m.role === "staff" && m.permissions.some(isStaffPermission);
}

/** 排點觀看權限：該場正取的人與幹部以上 */
export function canViewBoard(m: Membership | null | undefined, isConfirmedForSession: boolean): boolean {
  return isConfirmedForSession || isStaffOrOwner(m);
}

/** 分享連結：場次結束 24 小時後失效 */
export function boardLinkValid(sessionEndsAt: Date, now: Date = new Date()): boolean {
  return now.getTime() <= sessionEndsAt.getTime() + 24 * 60 * 60 * 1000;
}

/** 分批報名用的身分層級 */
export function tierOf(role: MemberRole | null | undefined): "staff" | "member" | "external" {
  if (role === "owner" || role === "staff") return "staff";
  if (role === "member") return "member";
  return "external";
}

export class PermissionError extends UserError {
  constructor(message = "沒有權限執行這個動作") {
    super(message);
    this.name = "PermissionError";
  }
}

export function assertCan(m: Membership | null | undefined, action: Action): void {
  if (!can(m, action)) throw new PermissionError();
}
