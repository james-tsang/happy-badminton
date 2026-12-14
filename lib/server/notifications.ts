import "server-only";
import { inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { lineUsage, notifications, users } from "@/db/schema";
import { shouldSendLine, type NotificationType } from "@/lib/notify";
import { appUrl } from "./mail";

export interface NotifyInput {
  userIds: string[];
  type: NotificationType;
  title: string;
  body?: string;
  link?: string;
}

function currentMonth() {
  return new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 7);
}

async function pushLine(to: string, text: string): Promise<boolean> {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) {
    console.info(`[line] (未設定 token) to=${to}: ${text}`);
    return false;
  }
  const res = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ to, messages: [{ type: "text", text }] }),
  });
  if (!res.ok) console.error("[line] push failed", res.status, await res.text());
  return res.ok;
}

/** 站內通知一律寫入；符合條件的再發 LINE。失敗不影響主要流程。 */
export async function notify(input: NotifyInput) {
  const ids = [...new Set(input.userIds)].filter(Boolean);
  if (!ids.length) return;
  await db.insert(notifications).values(
    ids.map((userId) => ({ userId, type: input.type, title: input.title, body: input.body ?? null, link: input.link ?? null })),
  );

  const recipients = await db
    .select({ id: users.id, lineUserId: users.lineUserId, prefs: users.notificationPrefs })
    .from(users)
    .where(inArray(users.id, ids));
  const quota = Number(process.env.LINE_MONTHLY_QUOTA ?? 200);
  const month = currentMonth();

  for (const r of recipients) {
    const usage = await db.query.lineUsage.findFirst({ where: sql`${lineUsage.month} = ${month}` });
    const send = shouldSendLine({
      type: input.type,
      used: usage?.sent ?? 0,
      quota,
      userOptedOut: r.prefs?.[input.type]?.line === false,
      hasLineId: Boolean(r.lineUserId),
    });
    if (!send) continue;
    const text = [input.title, input.body, input.link ? appUrl(input.link) : null].filter(Boolean).join("\n");
    try {
      if (await pushLine(r.lineUserId!, text)) {
        await db
          .insert(lineUsage)
          .values({ month, sent: 1 })
          .onConflictDoUpdate({ target: lineUsage.month, set: { sent: sql`${lineUsage.sent} + 1` } });
      }
    } catch (e) {
      console.error("[line] error", e);
    }
  }
}
