import { UserError } from "./errors";

// FormData 解析小工具

export function str(fd: FormData, key: string): string | null {
  const v = fd.get(key);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
}

export function int(fd: FormData, key: string): number | null {
  const v = str(fd, key);
  if (v == null) return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

export function bool(fd: FormData, key: string): boolean {
  const v = fd.get(key);
  return v === "on" || v === "true" || v === "1";
}

export function oneOf<T extends string>(fd: FormData, key: string, values: readonly T[], fallback: T): T {
  const v = str(fd, key);
  return v && (values as readonly string[]).includes(v) ? (v as T) : fallback;
}

/** 把動作的錯誤轉成表單訊息；其他錯誤繼續往外丟 */
export function errorMessage(e: unknown): string {
  if (e instanceof UserError) return e.message;
  throw e;
}

export class FormError extends UserError {}
