"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sessions } from "@/db/schema";
import { FormError, bool, errorMessage, int, str } from "@/lib/form";
import { can } from "@/lib/permissions";
import { actor, asMembership, membershipOf } from "@/lib/server/current-user";
import { parseFeeForm } from "@/lib/server/groups";
import * as reg from "@/lib/server/registrations";
import { setSessionFee } from "@/lib/server/sessions";
import { fromTaipei, parseTime } from "@/lib/time";

type State = { error?: string; ok?: string } | null | undefined;

function sid(fd: FormData) {
  const id = str(fd, "sessionId");
  if (!id) throw new FormError("缺少場次");
  return id;
}

async function run(fd: FormData, fn: (sessionId: string, userId: string) => Promise<unknown>, ok?: string): Promise<State> {
  const sessionId = sid(fd);
  try {
    const me = await actor();
    await fn(sessionId, me.id);
  } catch (e) {
    if (e instanceof Error && e.message === "PROFILE_INCOMPLETE")
      redirect(`/onboarding?required=1&next=${encodeURIComponent(`/sessions/${sessionId}`)}`);
    return { error: errorMessage(e) };
  }
  revalidatePath(`/sessions/${sessionId}`);
  return ok ? { ok } : null;
}

export async function registerAction(_: State, fd: FormData) {
  return run(fd, (s, u) => reg.register(s, u));
}

export async function cancelAction(_: State, fd: FormData) {
  return run(fd, (s, u) => reg.cancelRegistration(s, u), "已取消報名");
}

export async function leaveAction(_: State, fd: FormData) {
  return run(fd, (s, u) => reg.takeLeave(s, u), "已請假，名額已釋出");
}

export async function cancelLeaveAction(_: State, fd: FormData) {
  return run(fd, (s, u) => reg.cancelLeave(s, u));
}

export async function promoteAction(_: State, fd: FormData) {
  return run(fd, (s, u) => reg.manualPromote(s, str(fd, "regId")!, u));
}

export async function removeAction(_: State, fd: FormData) {
  return run(fd, (s, u) => reg.removeRegistration(s, str(fd, "regId")!, u));
}

export async function approvalAction(_: State, fd: FormData) {
  return run(fd, (s, u) => reg.decideLevelApproval(s, str(fd, "regId")!, bool(fd, "approve"), u));
}

export async function adjustAction(_: State, fd: FormData) {
  return run(fd, (s, u) => reg.adjustSession(s, u, { courts: int(fd, "courts") ?? 0, capacity: int(fd, "capacity") ?? 0 }), "已調整");
}

export async function cancelSessionAction(_: State, fd: FormData) {
  return run(fd, (s, u) => reg.cancelSession(s, u), "場次已取消，已通知所有報名者");
}

export async function rescheduleAction(_: State, fd: FormData) {
  return run(
    fd,
    async (s, u) => {
      const session = await db.query.sessions.findFirst({ where: eq(sessions.id, s) });
      if (!session) throw new FormError("找不到場次");
      const date = str(fd, "date");
      const start = str(fd, "startTime");
      const end = str(fd, "endTime");
      if (!date || !start || !end) throw new FormError("請填日期與時間");
      const [y, m, d] = date.split("-").map(Number);
      const startsAt = fromTaipei(y, m, d, Math.floor(parseTime(start) / 60), parseTime(start) % 60);
      let endsAt = fromTaipei(y, m, d, Math.floor(parseTime(end) / 60), parseTime(end) % 60);
      if (endsAt <= startsAt) endsAt = new Date(endsAt.getTime() + 86_400_000);
      await reg.rescheduleSession(s, u, startsAt, endsAt);
    },
    "已變更時間，已通知所有報名者",
  );
}

/** 單場修改收費方式（或改回跟固定時段一樣） */
export async function sessionFeeAction(_: State, fd: FormData) {
  const reset = bool(fd, "reset");
  return run(
    fd,
    async (s, u) => {
      const session = await db.query.sessions.findFirst({ where: eq(sessions.id, s) });
      if (!session) throw new FormError("找不到場次");
      if (!can(asMembership(await membershipOf(session.groupId, u)), "edit_schedules")) throw new FormError("沒有權限");
      if (session.status !== "scheduled" || session.startsAt <= new Date()) throw new FormError("場次已開始或已結束，不能改收費");
      await setSessionFee(s, reset ? null : parseFeeForm(fd));
    },
    reset ? "已改回跟固定時段一樣" : "已更新這一場的收費",
  );
}
