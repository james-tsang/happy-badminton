// 整合測試：用記憶體中的 PGlite 取代 @/db，套用真正的 migration
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "@/db/schema";

export async function createTestDb() {
  const client = new PGlite();
  const dir = path.resolve(import.meta.dirname, "../../db/migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    // PGlite 沒有 PostGIS；地理欄位第一期不查詢，測試時換成 text
    const ddl = readFileSync(path.join(dir, file), "utf8").replace(/geometry\(point[^)]*\)/g, "text");
    if (/"geometry|"geography/.test(ddl)) throw new Error("migration 裡的 PostGIS 型別被加了引號，真的 Postgres 會失敗");
    for (const stmt of ddl.split("--> statement-breakpoint")) if (stmt.trim()) await client.exec(stmt);
  }
  return { client, db: drizzle(client, { schema }) };
}
