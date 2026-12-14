// 名牌字色：依底色亮度選深或淺，對比至少 4.5:1（WCAG）

export const DARK_TEXT = "#2B211B";
export const LIGHT_TEXT = "#FFFFFF";

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * 回傳對比較高的字色。若深淺兩色都不到 4.5:1（極少數中間調），
 * 退回純黑或純白中對比較高者。
 */
export function readableTextColor(background: string): string {
  const dark = contrastRatio(background, DARK_TEXT);
  const light = contrastRatio(background, LIGHT_TEXT);
  const best = dark >= light ? DARK_TEXT : LIGHT_TEXT;
  if (Math.max(dark, light) >= 4.5) return best;
  return contrastRatio(background, "#000000") >= contrastRatio(background, "#FFFFFF") ? "#000000" : "#FFFFFF";
}
