// 通知事件與 LINE 額度規則（純函式）

export const NOTIFICATION_TYPES = {
  waitlist_promoted: { label: "候補轉正取", line: true, priority: true },
  session_changed: { label: "場次取消或時間變更", line: true, priority: true },
  approval_result: { label: "報名被核准或拒絕", line: true, priority: false },
  registered: { label: "報名成功", line: false, priority: false },
  reminder: { label: "開打前提醒", line: false, priority: false },
  paid_until_expiring: { label: "「已繳至」快到期", line: false, priority: false },
  unpaid_after_session: { label: "場次結束後未標記付款", line: false, priority: false },
  join_request: { label: "有人申請加入", line: false, priority: false },
  promotion_pending: { label: "轉正達標待核准", line: false, priority: false },
  announcement: { label: "幹部公告", line: false, priority: false },
  owner_transfer: { label: "轉讓團主", line: false, priority: false },
  level_approval: { label: "程度不符待核准", line: false, priority: false },
} as const;

export type NotificationType = keyof typeof NOTIFICATION_TYPES;

// 第一期：LINE 只發「候補轉正取」
export const PHASE1_LINE_TYPES: ReadonlySet<NotificationType> = new Set(["waitlist_promoted"]);

/**
 * 這則通知要不要走 LINE：
 * - 第一期只有候補轉正取
 * - 額度用到 80% 後只發最優先的（候補轉正、場次取消）
 * - 額度用完全部改站內
 * - 使用者可以自己關掉
 */
export function shouldSendLine(opts: {
  type: NotificationType;
  used: number;
  quota: number;
  userOptedOut: boolean;
  hasLineId: boolean;
  enabledTypes?: ReadonlySet<NotificationType>;
}): boolean {
  const enabled = opts.enabledTypes ?? PHASE1_LINE_TYPES;
  if (!opts.hasLineId || opts.userOptedOut || !enabled.has(opts.type)) return false;
  if (opts.used >= opts.quota) return false;
  if (opts.used >= opts.quota * 0.8) return NOTIFICATION_TYPES[opts.type].priority;
  return true;
}
