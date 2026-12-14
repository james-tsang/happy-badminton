export const MIN_LEVEL = 1;
export const MAX_LEVEL = 18;

// 參考台灣羽球推廣協會分級
export const LEVEL_BANDS = [
  { min: 1, max: 3, name: "新手階" },
  { min: 4, max: 5, name: "初階" },
  { min: 6, max: 7, name: "初中階" },
  { min: 8, max: 9, name: "中階" },
  { min: 10, max: 12, name: "中進階" },
  { min: 13, max: 15, name: "高階" },
  { min: 16, max: 18, name: "職業級" },
] as const;

export function levelBand(level: number): string {
  return LEVEL_BANDS.find((b) => level >= b.min && level <= b.max)?.name ?? "";
}

export function isValidLevel(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) >= MIN_LEVEL && (n as number) <= MAX_LEVEL;
}

/** 有效等級：團內等級優先，沒有才用自評等級 */
export function effectiveLevel(groupLevel: number | null | undefined, selfLevel: number | null | undefined): number | null {
  return groupLevel ?? selfLevel ?? null;
}

/** 程度顯示：X 級以上／X 級以下／X–Y 級／不限 */
export function formatLevelRange(min: number | null | undefined, max: number | null | undefined): string {
  if (min != null && max != null) return min === max ? `${min} 級` : `${min}–${max} 級`;
  if (min != null) return `${min} 級以上`;
  if (max != null) return `${max} 級以下`;
  return "不限";
}

export function levelInRange(level: number | null, min: number | null | undefined, max: number | null | undefined): boolean {
  if (min == null && max == null) return true;
  if (level == null) return false;
  return (min == null || level >= min) && (max == null || level <= max);
}
