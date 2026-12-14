import { describe, expect, it } from "vitest";
import {
  canRegisterAt,
  cancelDeadlineAt,
  describeFee,
  feeFor,
  normalizeFee,
  splitPerPerson,
  registrationOpensAt,
  sessionFollowsSchedule,
  tierOpensAt,
  upcomingOccurrences,
} from "@/lib/schedule";
import { fromTaipei, taipeiParts } from "@/lib/time";

describe("upcomingOccurrences", () => {
  // 2026-12-14 是週一
  const now = fromTaipei(2026, 12, 14, 10, 0);
  it("generates 4 weeks of Sunday 14:00–17:00", () => {
    const occ = upcomingOccurrences({ weekday: 0, startTime: "14:00", endTime: "17:00" }, now);
    expect(occ).toHaveLength(4);
    expect(occ[0].startsAt).toEqual(fromTaipei(2026, 12, 20, 14, 0));
    expect(occ[0].endsAt).toEqual(fromTaipei(2026, 12, 20, 17, 0));
    expect(occ[3].startsAt).toEqual(fromTaipei(2027, 1, 10, 14, 0));
    for (const o of occ) expect(taipeiParts(o.startsAt).weekday).toBe(0);
  });
  it("includes today only if not started", () => {
    const later = upcomingOccurrences({ weekday: 1, startTime: "19:00", endTime: "22:00" }, now);
    expect(later[0].startsAt).toEqual(fromTaipei(2026, 12, 14, 19, 0));
    const earlier = upcomingOccurrences({ weekday: 1, startTime: "08:00", endTime: "09:00" }, now);
    expect(earlier[0].startsAt).toEqual(fromTaipei(2026, 12, 21, 8, 0));
  });
  it("handles sessions past midnight", () => {
    const [o] = upcomingOccurrences({ weekday: 5, startTime: "22:00", endTime: "00:30" }, now);
    expect(o.endsAt.getTime() - o.startsAt.getTime()).toBe(150 * 60_000);
  });
});

describe("registrationOpensAt", () => {
  it("opens at the previous Sunday 21:00 for a next-Sunday session", () => {
    const session = fromTaipei(2026, 12, 20, 14, 0); // 週日
    expect(registrationOpensAt(session, 0, "21:00")).toEqual(fromTaipei(2026, 12, 13, 21, 0));
  });
  it("same-day earlier open time counts", () => {
    const session = fromTaipei(2026, 12, 16, 19, 0); // 週三晚上
    expect(registrationOpensAt(session, 3, "08:00")).toEqual(fromTaipei(2026, 12, 16, 8, 0));
  });
  it("Wednesday session opened on Sunday night", () => {
    const session = fromTaipei(2026, 12, 16, 19, 0);
    expect(registrationOpensAt(session, 0, "21:00")).toEqual(fromTaipei(2026, 12, 13, 21, 0));
  });
  it("null when not configured", () => {
    expect(registrationOpensAt(new Date(), null, null)).toBeNull();
  });
});

describe("batch opening", () => {
  const opens = fromTaipei(2026, 12, 13, 21, 0);
  const offsets = { staff: 0, member: 60, external: 24 * 60 };
  it("staggers tiers", () => {
    expect(tierOpensAt(opens, offsets, "member")).toEqual(fromTaipei(2026, 12, 13, 22, 0));
    expect(canRegisterAt(fromTaipei(2026, 12, 13, 21, 30), opens, offsets, "staff")).toBe(true);
    expect(canRegisterAt(fromTaipei(2026, 12, 13, 21, 30), opens, offsets, "member")).toBe(false);
    expect(canRegisterAt(fromTaipei(2026, 12, 14, 20, 59), opens, offsets, "external")).toBe(false);
    expect(canRegisterAt(fromTaipei(2026, 12, 14, 21, 0), opens, offsets, "external")).toBe(true);
  });
  it("no offsets means everyone at once; no open time means always", () => {
    expect(canRegisterAt(opens, opens, null, "external")).toBe(true);
    expect(canRegisterAt(new Date(0), null, offsets, "external")).toBe(true);
  });
});

describe("misc", () => {
  it("cancel deadline", () => {
    const s = fromTaipei(2026, 12, 20, 14, 0);
    expect(cancelDeadlineAt(s, 24)).toEqual(fromTaipei(2026, 12, 19, 14, 0));
    expect(cancelDeadlineAt(s, null)).toBeNull();
  });
  it("schedule edits only touch unopened, uncustomized sessions", () => {
    const now = fromTaipei(2026, 12, 14, 10, 0);
    const future = fromTaipei(2026, 12, 20, 14, 0);
    expect(sessionFollowsSchedule({ startsAt: future, customized: false, registrationOpensAt: fromTaipei(2026, 12, 15) }, now)).toBe(true);
    expect(sessionFollowsSchedule({ startsAt: future, customized: false, registrationOpensAt: fromTaipei(2026, 12, 13) }, now)).toBe(false);
    expect(sessionFollowsSchedule({ startsAt: future, customized: true, registrationOpensAt: fromTaipei(2026, 12, 15) }, now)).toBe(false);
    // 沒有開放時間＝產生後立即開放，所以不跟著改
    expect(sessionFollowsSchedule({ startsAt: future, customized: false, registrationOpensAt: null }, now)).toBe(false);
  });
  it("fees", () => {
    const base = { feeAmount: 250, feeMale: 300, feeFemale: 200, feeCourt: 120, feeShuttle: null, shuttleCount: null, shuttleGrade: null, feeNote: null };
    expect(feeFor({ ...base, feeType: "flat" }, "female")).toBe(250);
    expect(feeFor({ ...base, feeType: "by_sex" }, "female")).toBe(200);
    expect(feeFor({ ...base, feeType: "by_sex" }, "male")).toBe(300);
    expect(feeFor({ ...base, feeType: "split" }, "male")).toBeNull();
    expect(feeFor({ ...base, feeType: "court_own_shuttle" }, "male")).toBe(120);
  });
  const empty = { feeAmount: null, feeMale: null, feeFemale: null, feeCourt: null, feeShuttle: null, shuttleCount: null, shuttleGrade: null, feeNote: null };
  it("switching fee type clears the other fields", () => {
    const f = normalizeFee({ ...empty, feeType: "court_own_shuttle", feeAmount: 250, feeMale: 300, feeCourt: 150, shuttleCount: 2, shuttleGrade: "RSL 4 號", feeNote: "x" });
    expect(f).toEqual({ ...empty, feeType: "court_own_shuttle", feeCourt: 150, shuttleCount: 2, shuttleGrade: "RSL 4 號" });
    expect(normalizeFee({ ...empty, feeType: "flat", feeAmount: 250, feeCourt: 900 })).toEqual({ ...empty, feeType: "flat", feeAmount: 250 });
  });
  it("split fees may be left blank", () => {
    expect(describeFee({ ...empty, feeType: "split" })).toBe("場地加球錢均分");
    expect(describeFee({ ...empty, feeType: "split", feeCourt: 1200, feeShuttle: 400 })).toBe("場地加球錢均分（場地 $1200＋球 $400）");
    expect(splitPerPerson({ ...empty, feeType: "split", feeCourt: 1200, feeShuttle: 400 }, 12)).toBe(134);
    expect(splitPerPerson({ ...empty, feeType: "split" }, 12)).toBeNull();
  });
  it("court + own shuttles", () => {
    expect(describeFee({ ...empty, feeType: "court_own_shuttle", feeCourt: 150, shuttleCount: 2, shuttleGrade: "RSL 4 號" })).toBe("場地 $150＋自備 2 顆 RSL 4 號");
    expect(describeFee({ ...empty, feeType: "court_own_shuttle" })).toBe("場地費＋自備球");
  });
});
