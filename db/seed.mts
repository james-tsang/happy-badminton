// 開發用假資料：npm run db:seed
// 用「開發者登入」輸入下面的暱稱即可登入（例如：小黑）
import { config } from "dotenv";
// 跟 Next.js 一樣：.env.local 優先，再讀 .env
config({ path: [".env.local", ".env"], quiet: true });
import { randomInt } from "node:crypto";
import { drizzle } from "drizzle-orm/postgres-js";
import { eq } from "drizzle-orm";
import postgres from "postgres";
import * as schema from "./schema.ts";
import { generatePersonalCode } from "../lib/personal-code.ts";
import { fromTaipei, taipeiParts } from "../lib/time.ts";

const client = postgres(process.env.DATABASE_URL!, { max: 1 });
const db = drizzle(client, { schema });
const { users, authIdentities, groups, groupMembers, venues, schedules, sessions, registrations, groupCreationCodes } = schema;

const NAMES = ["小黑", "阿華", "小美", "大雄", "胖虎", "靜香", "小夫", "阿明", "小芳", "阿傑", "小玉", "阿豪", "小婷", "阿凱", "小雯", "阿宏", "小琪", "阿誠", "小萱", "阿翔"];

async function user(nickname: string, i: number) {
  const existing = await db.query.authIdentities.findFirst({ where: eq(authIdentities.providerAccountId, `dev:${nickname}`) });
  if (existing) return existing.userId;
  const [u] = await db
    .insert(users)
    .values({
      nickname,
      sex: i % 3 === 2 ? "female" : "male",
      selfLevel: 3 + randomInt(10),
      personalCode: generatePersonalCode(),
      platformRole: i === 0 ? "super_admin" : null,
      termsAcceptedAt: new Date(),
    })
    .returning();
  await db.insert(authIdentities).values({ userId: u.id, provider: "credentials", providerAccountId: `dev:${nickname}`, emailVerifiedAt: new Date() });
  return u.id;
}

const ids: string[] = [];
for (let i = 0; i < NAMES.length; i++) ids.push(await user(NAMES[i], i));

let group = await db.query.groups.findFirst({ where: eq(groups.name, "狗團") });
if (!group) {
  [group] = await db.insert(groups).values({ name: "狗團", intro: "週日下午快樂打球，新手友善！", ownerId: ids[0], inviteToken: "dev-invite" }).returning();
  const [venue] = await db.insert(venues).values({ name: "XX 運動中心", address: "台北市信義區" }).returning();
  await db.insert(schedules).values({
    groupId: group.id,
    venueId: venue.id,
    weekday: 0,
    startTime: "14:00",
    endTime: "17:00",
    courts: 2,
    capacity: 16,
    feeType: "flat",
    feeAmount: 250,
    beginnerFriendly: true,
  });
  await db.insert(groupMembers).values(
    ids.map((userId, i) => ({ groupId: group!.id, userId, role: i === 0 ? ("owner" as const) : i === 1 ? ("staff" as const) : ("member" as const), permissions: i === 1 ? ["run_board", "mark_payment", "manage_registrations"] : [] })),
  );

  // 今天的場次（給排點測試用）：現在起 3 小時
  const now = taipeiParts(new Date());
  const startsAt = fromTaipei(now.year, now.month, now.day, now.hour, 0);
  const [today] = await db
    .insert(sessions)
    .values({ groupId: group.id, venueId: venue.id, startsAt: new Date(startsAt.getTime() + 60 * 60_000), endsAt: new Date(startsAt.getTime() + 4 * 3_600_000), courts: 2, capacity: 16, feeType: "flat", feeAmount: 250, boardToken: "dev-board", customized: true })
    .returning();
  await db.insert(registrations).values(
    ids.slice(0, 18).map((userId, i) => ({ sessionId: today.id, userId, status: i < 16 ? ("confirmed" as const) : ("waitlisted" as const), queuedAt: new Date(Date.now() - (20 - i) * 60_000) })),
  );
}

await db.insert(groupCreationCodes).values({ code: "DEVCODE1", createdBy: ids[0] }).onConflictDoNothing();
console.log("seeded: 狗團, 20 位成員（開發者登入：小黑＝團主兼超級管理員、阿華＝幹部），開團邀請碼 DEVCODE1");
await client.end();
