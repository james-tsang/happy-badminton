import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pg?: ReturnType<typeof postgres> };

const client =
  globalForDb.pg ??
  postgres(process.env.DATABASE_URL!, {
    // Supabase 的 transaction pooler 不支援 prepared statements
    prepare: false,
    max: Number(process.env.DB_POOL_MAX ?? 10),
    // Serverless 函式睡著時，連線可能已被對方關掉；醒來後不要卡在死掉的連線上
    idle_timeout: 20,
    max_lifetime: 60 * 5,
    connect_timeout: 10,
    // 新連線預設會先查一次資料型別；跟並行查詢擠在一起時 Supabase 的 transaction pooler 會卡死
    //（正式環境實測：登入後首頁同時查好幾張表，整頁等到 300 秒逾時）。我們沒有自訂型別，關掉不影響解析
    fetch_types: false,
  });
if (process.env.NODE_ENV !== "production") globalForDb.pg = client;

export const db = drizzle(client, { schema });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
