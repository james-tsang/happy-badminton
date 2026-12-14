import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { oauthProviders } from "@/auth";
import { db } from "@/db";

export const dynamic = "force-dynamic";

// 上線檢查：只回報設定有沒有、資料庫通不通，不回傳任何值
export async function GET() {
  const has = (k: string) => Boolean(process.env[k]);
  let database = false;
  try {
    await db.execute(sql`select 1`);
    database = true;
  } catch {}
  return NextResponse.json({
    database,
    loginProviders: ["credentials", ...oauthProviders],
    env: Object.fromEntries(
      ["AUTH_SECRET", "AUTH_URL", "AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET", "AUTH_LINE_ID", "SUPABASE_SERVICE_ROLE_KEY", "CRON_SECRET", "RESEND_API_KEY", "LINE_CHANNEL_ACCESS_TOKEN"].map((k) => [k, has(k)]),
    ),
  });
}
