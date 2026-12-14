import { describe, expect, it } from "vitest";
import { boardLinkValid, can, canViewBoard, hasAnyManagePermission, tierOf } from "@/lib/permissions";

const owner = { role: "owner" as const, permissions: [] };
const staff = { role: "staff" as const, permissions: ["mark_payment", "run_board"] };
const bareStaff = { role: "staff" as const, permissions: [] };
const member = { role: "member" as const, permissions: ["mark_payment"] };

describe("permissions", () => {
  it("owner can do everything", () => {
    for (const a of ["edit_group", "dissolve", "mark_payment", "run_board"] as const) expect(can(owner, a)).toBe(true);
  });
  it("staff only gets granted permissions", () => {
    expect(can(staff, "mark_payment")).toBe(true);
    expect(can(staff, "run_board")).toBe(true);
    expect(can(staff, "create_invite")).toBe(false);
  });
  it("owner-only actions cannot be granted", () => {
    expect(can({ role: "staff", permissions: ["edit_group", "dissolve"] }, "edit_group")).toBe(false);
    expect(can({ role: "staff", permissions: ["transfer_owner"] }, "transfer_owner")).toBe(false);
  });
  it("members never get permissions even if stored", () => {
    expect(can(member, "mark_payment")).toBe(false);
    expect(can(null, "run_board")).toBe(false);
  });
  it("manage entry visibility", () => {
    expect(hasAnyManagePermission(owner)).toBe(true);
    expect(hasAnyManagePermission(staff)).toBe(true);
    expect(hasAnyManagePermission(bareStaff)).toBe(false);
    expect(hasAnyManagePermission(member)).toBe(false);
  });
  it("board visibility: confirmed players and staff", () => {
    expect(canViewBoard(member, true)).toBe(true);
    expect(canViewBoard(member, false)).toBe(false);
    expect(canViewBoard(bareStaff, false)).toBe(true);
    expect(canViewBoard(null, false)).toBe(false);
  });
  it("share link expires 24h after session end", () => {
    const end = new Date("2026-12-13T09:00:00Z");
    expect(boardLinkValid(end, new Date("2026-12-14T08:59:00Z"))).toBe(true);
    expect(boardLinkValid(end, new Date("2026-12-14T09:01:00Z"))).toBe(false);
  });
  it("tiers", () => {
    expect(tierOf("owner")).toBe("staff");
    expect(tierOf("staff")).toBe("staff");
    expect(tierOf("member")).toBe("member");
    expect(tierOf("external")).toBe("external");
    expect(tierOf(null)).toBe("external");
  });
});
