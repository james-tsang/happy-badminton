import "dotenv/config";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const client = postgres(process.env.DATABASE_URL!, { max: 1 });
await client`create extension if not exists postgis`;
await migrate(drizzle(client), { migrationsFolder: "db/migrations" });
await client.end();
console.log("migrations applied");
