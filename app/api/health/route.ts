import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { oauthProviders } from "@/auth";
import { db } from "@/db";

export const dynamic = "force-dynamic";

// 上線檢查：只回報設定有沒有、資料庫通不通，不回傳任何值
function withTimeout<T>(p: Promise<T>, ms: number) {
  return Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);
}

export async function GET() {
  const has = (k: string) => Boolean(process.env[k]);
  let database = false;
  try {
    await withTimeout(db.execute(sql`select 1`), 8000);
    database = true;
  } catch {}
  // 同時送出兩個查詢：確認連線池能處理並行查詢
  let parallelQueries = false;
  try {
    await withTimeout(Promise.all([db.execute(sql`select 1`), db.execute(sql`select 2`)]), 8000);
    parallelQueries = true;
  } catch {}
  return NextResponse.json({
    database,
    parallelQueries,
    loginProviders: ["credentials", ...oauthProviders],
    env: Object.fromEntries(
      ["AUTH_SECRET", "AUTH_URL", "AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET", "AUTH_LINE_ID", "SUPABASE_SERVICE_ROLE_KEY", "CRON_SECRET", "RESEND_API_KEY", "LINE_CHANNEL_ACCESS_TOKEN"].map((k) => [k, has(k)]),
    ),
  });
}
