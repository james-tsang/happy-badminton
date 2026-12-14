import { describe, expect, it } from "vitest";
import { canSee } from "@/lib/privacy";

describe("field visibility", () => {
  it("self always sees", () => expect(canSee("private", "self")).toBe(true));
  it("private hides from staff", () => expect(canSee("private", "group_staff")).toBe(false));
  it("group_staff shows to staff only", () => {
    expect(canSee("group_staff", "group_staff")).toBe(true);
    expect(canSee("group_staff", "public")).toBe(false);
  });
  it("public shows to everyone", () => expect(canSee("public", "public")).toBe(true));
});
