import { describe, expect, it } from "vitest";
import { shouldSendLine } from "@/lib/notify";

const base = { quota: 200, userOptedOut: false, hasLineId: true };

describe("LINE quota rules", () => {
  it("phase 1 only sends waitlist promotions", () => {
    expect(shouldSendLine({ ...base, type: "waitlist_promoted", used: 0 })).toBe(true);
    expect(shouldSendLine({ ...base, type: "registered", used: 0 })).toBe(false);
    expect(shouldSendLine({ ...base, type: "approval_result", used: 0 })).toBe(false);
  });
  it("at 80% only priority types still go out", () => {
    const all = new Set(["waitlist_promoted", "approval_result", "session_changed"] as const);
    expect(shouldSendLine({ ...base, type: "approval_result", used: 159, enabledTypes: all })).toBe(true);
    expect(shouldSendLine({ ...base, type: "approval_result", used: 160, enabledTypes: all })).toBe(false);
    expect(shouldSendLine({ ...base, type: "session_changed", used: 160, enabledTypes: all })).toBe(true);
    expect(shouldSendLine({ ...base, type: "waitlist_promoted", used: 199 })).toBe(true);
  });
  it("stops when quota is used up", () => {
    expect(shouldSendLine({ ...base, type: "waitlist_promoted", used: 200 })).toBe(false);
  });
  it("respects opt-out and missing LINE id", () => {
    expect(shouldSendLine({ ...base, type: "waitlist_promoted", used: 0, userOptedOut: true })).toBe(false);
    expect(shouldSendLine({ ...base, type: "waitlist_promoted", used: 0, hasLineId: false })).toBe(false);
  });
});
