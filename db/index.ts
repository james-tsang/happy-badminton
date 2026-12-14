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
  });
if (process.env.NODE_ENV !== "production") globalForDb.pg = client;

export const db = drizzle(client, { schema });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
