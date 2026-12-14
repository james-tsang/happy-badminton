import "server-only";
import { notFound } from "next/navigation";
import { can, hasAnyManagePermission, type Action } from "@/lib/permissions";
import { requireUser } from "@/lib/server/current-user";
import { groupWithMembership } from "@/lib/server/groups";

/** 管理頁面的伺服器端權限檢查；沒有權限一律 404 */
export async function requireManage(groupId: string, action?: Action) {
  const me = await requireUser(`/groups/${groupId}/manage`);
  const { group, membership } = await groupWithMembership(groupId, me.id);
  if (!group || group.dissolvedAt) notFound();
  if (action ? !can(membership, action) : !hasAnyManagePermission(membership)) notFound();
  return { me, group, membership: membership! };
}
