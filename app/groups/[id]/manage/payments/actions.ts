"use server";

import { revalidatePath } from "next/cache";
import { errorMessage, oneOf, str } from "@/lib/form";
import { actor } from "@/lib/server/current-user";
import { markPayments } from "@/lib/server/payments";

type State = { error?: string; ok?: string } | null | undefined;

export async function markPaymentsAction(_: State, fd: FormData): Promise<State> {
  try {
    const me = await actor();
    const sessionId = str(fd, "sessionId")!;
    const status = oneOf(fd, "status", ["paid", "unpaid", "refunded"] as const, "paid");
    await markPayments({
      sessionId,
      actorId: me.id,
      userIds: fd.getAll("userIds").map(String),
      status,
      method: status === "paid" ? oneOf(fd, "method", ["cash", "transfer", "line_pay", "season"] as const, "cash") : null,
    });
    revalidatePath(`/groups/${str(fd, "groupId")}/manage/payments/${sessionId}`);
    return { ok: "已更新" };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}
