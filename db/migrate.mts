import { config } from "dotenv";
// 跟 Next.js 一樣：.env.local 優先，再讀 .env
config({ path: [".env.local", ".env"], quiet: true });
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

// prepare: false：正式環境在 Vercel 建置時跑，走 Supabase 的 transaction pooler，不支援 prepared statements
const client = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false, onnotice: () => {} });
await client`create extension if not exists postgis`;
await migrate(drizzle(client), { migrationsFolder: "db/migrations" });
await client.end();
console.log("migrations applied");
