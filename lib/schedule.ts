import { addDays, fromTaipei, parseTime, taipeiParts } from "./time";

export const GENERATE_WEEKS = 4;

export interface ScheduleTimes {
  weekday: number; // 0=週日
  startTime: string;
  endTime: string;
}

export interface Occurrence {
  startsAt: Date;
  endsAt: Date;
}

/** 從 now 起算未來 weeks 週內、尚未開始的場次時間 */
export function upcomingOccurrences(s: ScheduleTimes, now: Date, weeks = GENERATE_WEEKS): Occurrence[] {
  const start = parseTime(s.startTime);
  let end = parseTime(s.endTime);
  if (end <= start) end += 24 * 60; // 跨午夜
  const today = taipeiParts(now);
  const base = fromTaipei(today.year, today.month, today.day);
  const result: Occurrence[] = [];
  for (let i = 0; i < weeks * 7; i++) {
    const day = addDays(base, i);
    if (taipeiParts(day).weekday !== s.weekday) continue;
    const startsAt = new Date(day.getTime() + start * 60_000);
    if (startsAt <= now) continue;
    result.push({ startsAt, endsAt: new Date(day.getTime() + end * 60_000) });
  }
  return result;
}

/**
 * 報名開放時間：「每週幾、幾點」開放之後最近的下一場。
 * 也就是場次開始前、最近一次的 (openWeekday, openTime)。
 * openWeekday 或 openTime 沒設定時回傳 null（產生後立即開放）。
 */
export function registrationOpensAt(startsAt: Date, openWeekday: number | null, openTime: string | null): Date | null {
  if (openWeekday == null || !openTime) return null;
  const minutes = parseTime(openTime);
  const p = taipeiParts(startsAt);
  const startDay = fromTaipei(p.year, p.month, p.day);
  for (let back = 0; back <= 7; back++) {
    const day = addDays(startDay, -back);
    if (taipeiParts(day).weekday !== openWeekday) continue;
    const candidate = new Date(day.getTime() + minutes * 60_000);
    if (candidate < startsAt) return candidate;
  }
  return null;
}

export type Tier = "staff" | "member" | "external";
export type BatchOffsets = Partial<Record<Tier, number>> | null | undefined;

/** 分批報名：各層級從開放時間依序往後錯開（分鐘） */
export function tierOpensAt(opensAt: Date | null, offsets: BatchOffsets, tier: Tier): Date | null {
  if (!opensAt) return null;
  return new Date(opensAt.getTime() + (offsets?.[tier] ?? 0) * 60_000);
}

export function canRegisterAt(now: Date, opensAt: Date | null, offsets: BatchOffsets, tier: Tier): boolean {
  const t = tierOpensAt(opensAt, offsets, tier);
  return t == null || now >= t;
}

export function cancelDeadlineAt(startsAt: Date, hoursBefore: number | null): Date | null {
  if (hoursBefore == null) return null;
  return new Date(startsAt.getTime() - hoursBefore * 3_600_000);
}

/**
 * 修改固定時段只影響尚未開放報名、也沒有單獨調整過的場次。
 */
export function sessionFollowsSchedule(
  s: { registrationOpensAt: Date | null; customized: boolean; startsAt: Date },
  now: Date,
): boolean {
  if (s.customized) return false;
  if (s.startsAt <= now) return false;
  return s.registrationOpensAt != null && s.registrationOpensAt > now;
}

export const FEE_TYPES = ["flat", "by_sex", "split", "court_own_shuttle", "other"] as const;
export type FeeType = (typeof FEE_TYPES)[number];

export const FEE_TYPE_LABEL: Record<FeeType, string> = {
  flat: "臨打價（統一價格）",
  by_sex: "男女不同價",
  split: "場地加球錢均分",
  court_own_shuttle: "場地費＋自備球",
  other: "其他",
};

export interface Fee {
  feeType: FeeType;
  feeAmount: number | null;
  feeMale: number | null;
  feeFemale: number | null;
  feeCourt: number | null;
  feeShuttle: number | null;
  shuttleCount: number | null;
  shuttleGrade: string | null;
  feeNote: string | null;
}

/** 只保留目前收費方式用得到的欄位，其他清成 null（避免切換方式後殘留舊數字） */
export function normalizeFee(f: Fee): Fee {
  const empty: Fee = {
    feeType: f.feeType,
    feeAmount: null,
    feeMale: null,
    feeFemale: null,
    feeCourt: null,
    feeShuttle: null,
    shuttleCount: null,
    shuttleGrade: null,
    feeNote: null,
  };
  switch (f.feeType) {
    case "flat":
      return { ...empty, feeAmount: f.feeAmount };
    case "by_sex":
      return { ...empty, feeMale: f.feeMale, feeFemale: f.feeFemale };
    case "split":
      return { ...empty, feeCourt: f.feeCourt, feeShuttle: f.feeShuttle };
    case "court_own_shuttle":
      return { ...empty, feeCourt: f.feeCourt, shuttleCount: f.shuttleCount, shuttleGrade: f.shuttleGrade };
    case "other":
      return { ...empty, feeNote: f.feeNote };
  }
}

/**
 * 某人這場的應付金額。
 * 均分要看實際人數，其他方式由幹部手填，回傳 null。
 */
export function feeFor(fee: Fee, sex: "male" | "female" | null | undefined): number | null {
  switch (fee.feeType) {
    case "flat":
      return fee.feeAmount;
    case "by_sex":
      return sex === "female" ? fee.feeFemale : sex === "male" ? fee.feeMale : null;
    case "court_own_shuttle":
      return fee.feeCourt;
    default:
      return null;
  }
}

/** 均分：每人大約多少（總額 ÷ 人數，無條件進位）；總額都沒填回傳 null */
export function splitPerPerson(fee: Fee, people: number): number | null {
  if (fee.feeType !== "split" || people <= 0) return null;
  if (fee.feeCourt == null && fee.feeShuttle == null) return null;
  return Math.ceil(((fee.feeCourt ?? 0) + (fee.feeShuttle ?? 0)) / people);
}

export function describeFee(fee: Fee): string {
  switch (fee.feeType) {
    case "flat":
      return fee.feeAmount != null ? `臨打 $${fee.feeAmount}` : "臨打";
    case "by_sex":
      return `男 $${fee.feeMale ?? "-"}／女 $${fee.feeFemale ?? "-"}`;
    case "split": {
      const parts = [fee.feeCourt != null && `場地 $${fee.feeCourt}`, fee.feeShuttle != null && `球 $${fee.feeShuttle}`].filter(Boolean);
      return parts.length ? `場地加球錢均分（${parts.join("＋")}）` : "場地加球錢均分";
    }
    case "court_own_shuttle": {
      const ball = fee.shuttleCount != null ? `自備 ${fee.shuttleCount} 顆${fee.shuttleGrade ? ` ${fee.shuttleGrade}` : ""}` : `自備球${fee.shuttleGrade ? `（${fee.shuttleGrade}）` : ""}`;
      return fee.feeCourt != null ? `場地 $${fee.feeCourt}＋${ball}` : `場地費＋${ball}`;
    }
    case "other":
      return fee.feeNote || "其他";
  }
}
