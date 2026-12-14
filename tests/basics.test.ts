import { describe, expect, it } from "vitest";
import { CODE_ALPHABET, generatePersonalCode, normalizePersonalCode } from "@/lib/personal-code";
import { effectiveLevel, formatLevelRange, levelBand, levelInRange } from "@/lib/level";
import { contrastRatio, readableTextColor } from "@/lib/color";

describe("personal code", () => {
  it("is 6 chars without 0/O/1/I", () => {
    for (let i = 0; i < 500; i++) {
      const c = generatePersonalCode();
      expect(c).toMatch(/^[A-Z2-9]{6}$/);
      expect(c).not.toMatch(/[01OI]/);
    }
    expect(CODE_ALPHABET).not.toMatch(/[01OI]/);
  });
  it("normalizes input", () => {
    expect(normalizePersonalCode(" ab 2cd3 ")).toBe("AB2CD3");
    expect(normalizePersonalCode("AB2CD")).toBeNull();
    expect(normalizePersonalCode("AB2CD0")).toBeNull();
    expect(normalizePersonalCode("ABICD3")).toBeNull();
  });
});

describe("level", () => {
  it("effective level prefers group level", () => {
    expect(effectiveLevel(9, 5)).toBe(9);
    expect(effectiveLevel(null, 5)).toBe(5);
    expect(effectiveLevel(null, null)).toBeNull();
  });
  it("formats ranges", () => {
    expect(formatLevelRange(6, null)).toBe("6 級以上");
    expect(formatLevelRange(null, 9)).toBe("9 級以下");
    expect(formatLevelRange(6, 9)).toBe("6–9 級");
    expect(formatLevelRange(null, null)).toBe("不限");
  });
  it("bands and range checks", () => {
    expect(levelBand(1)).toBe("新手階");
    expect(levelBand(12)).toBe("中進階");
    expect(levelBand(18)).toBe("職業級");
    expect(levelInRange(5, 6, null)).toBe(false);
    expect(levelInRange(null, null, null)).toBe(true);
    expect(levelInRange(null, 3, null)).toBe(false);
  });
});

describe("name card text color", () => {
  const samples = ["#E53935", "#1E88E5", "#43A047", "#FDD835", "#FFFFFF", "#000000", "#F7CF9C", "#777777", "#8E24AA"];
  it.each(samples)("%s reaches 4.5:1", (bg) => {
    expect(contrastRatio(bg, readableTextColor(bg))).toBeGreaterThanOrEqual(4.5);
  });
  it("picks dark text on yellow and light text on navy", () => {
    expect(readableTextColor("#FDD835")).toBe("#2B211B");
    expect(readableTextColor("#1A237E")).toBe("#FFFFFF");
  });
});
