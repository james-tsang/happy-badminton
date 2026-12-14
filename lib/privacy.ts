// 個資公開層級：不公開／所屬團的團主與幹部／所有人

export type Visibility = "private" | "group_staff" | "public";

export const VISIBILITY_LABEL: Record<Visibility, string> = {
  private: "不公開",
  group_staff: "所屬團的團主與幹部",
  public: "所有人",
};

/**
 * 看的人能不能看到這個欄位。
 * viewer：self 本人、group_staff 同一團的團主或幹部、public 其他人
 */
export function canSee(visibility: Visibility, viewer: "self" | "group_staff" | "public"): boolean {
  if (viewer === "self") return true;
  if (visibility === "public") return true;
  return visibility === "group_staff" && viewer === "group_staff";
}
