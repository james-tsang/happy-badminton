import { describe, expect, it } from "vitest";
import { fixedMemberSeats, isLateCancel, placement, promotions, waitlistPosition, type Reg } from "@/lib/registration";

const t = (m: number) => new Date(Date.UTC(2026, 11, 13, 0, m));
const reg = (id: string, status: Reg["status"], minute: number, isFixed = false): Reg => ({
  id,
  userId: `u${id}`,
  status,
  isFixed,
  queuedAt: t(minute),
});

describe("registration", () => {
  it("confirms until full, then waitlists", () => {
    const regs = [reg("a", "confirmed", 1), reg("b", "confirmed", 2)];
    expect(placement(regs, 3)).toBe("confirmed");
    expect(placement(regs, 2)).toBe("waitlisted");
  });
  it("on_leave / cancelled / pending do not take seats", () => {
    const regs = [reg("a", "on_leave", 1, true), reg("b", "cancelled", 2), reg("c", "pending_approval", 3)];
    expect(placement(regs, 1)).toBe("confirmed");
  });
  it("auto promotes in queue order", () => {
    const regs = [
      reg("a", "confirmed", 1),
      reg("b", "cancelled", 2),
      reg("d", "waitlisted", 5),
      reg("c", "waitlisted", 4),
      reg("e", "waitlisted", 6),
    ];
    expect(promotions(regs, 3, "auto")).toEqual(["c", "d"]);
    expect(promotions(regs, 3, "manual")).toEqual([]);
  });
  it("does not demote when capacity drops", () => {
    const regs = [reg("a", "confirmed", 1), reg("b", "confirmed", 2), reg("c", "waitlisted", 3)];
    expect(promotions(regs, 1, "auto")).toEqual([]);
  });
  it("waitlist position", () => {
    const regs = [reg("a", "confirmed", 1), reg("c", "waitlisted", 9), reg("b", "waitlisted", 3)];
    expect(waitlistPosition(regs, "b")).toBe(1);
    expect(waitlistPosition(regs, "c")).toBe(2);
    expect(waitlistPosition(regs, "a")).toBeNull();
  });
  it("late cancel", () => {
    expect(isLateCancel(t(10), t(5))).toBe(true);
    expect(isLateCancel(t(1), t(5))).toBe(false);
    expect(isLateCancel(t(10), null)).toBe(false);
  });
  it("fixed members get seats only once", () => {
    const regs = [reg("a", "on_leave", 1, true)];
    expect(fixedMemberSeats(["ua", "ux", "uy"], regs)).toEqual(["ux", "uy"]);
  });
});
