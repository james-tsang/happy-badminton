// 把某位會員設為超級管理員：npm run admin:grant -- <個人代碼或 email>
import { config } from "dotenv";
// 跟 Next.js 一樣：.env.local 優先，再讀 .env
config({ path: [".env.local", ".env"], quiet: true });
import postgres from "postgres";

const who = process.argv[2];
if (!who) {
  console.error("用法：npm run admin:grant -- <個人代碼或 email>");
  process.exit(1);
}
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const rows = await sql`
  update users set platform_role = 'super_admin'
  where personal_code = ${who.toUpperCase()}
     or id in (select user_id from auth_identities where lower(email) = ${who.toLowerCase()})
  returning nickname, personal_code`;
console.log(rows.length ? `已設為超級管理員：${rows.map((r) => `${r.nickname}（${r.personal_code}）`).join("、")}` : "找不到這位會員");
await sql.end();
