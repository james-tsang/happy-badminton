# 黑皮羽球

羽球團報名與排點系統（第一期）。需求見 [docs/SRS.md](docs/SRS.md)，開發慣例見 [CLAUDE.md](CLAUDE.md)。

## 本機開發

需要 Node 22 與 Docker Desktop。**先打開 Docker.app**（第一次要等它跑起來，選單列的鯨魚圖示不再轉動），否則 `supabase start` 會出現 `failed to connect to the docker API`。

```bash
npm install
npx supabase start            # 本機 Supabase（Postgres + PostGIS + Realtime）；第一次要下載映像檔，約幾分鐘
cp .env.example .env.local    # 把 supabase start 印出的 ANON_KEY / SERVICE_ROLE_KEY 填進去
npx auth secret               # 產生 AUTH_SECRET（會寫進 .env.local）
npm run db:migrate
npm run db:seed               # 假資料：狗團、20 位成員、今天一場
npm run dev                   # http://localhost:3000
```

`db:migrate`、`db:seed` 跟 Next.js 一樣讀 `.env.local`（沒有才讀 `.env`）。

**用手機或其他電腦測試**：不要打 `localhost`（那是指那台裝置自己），改用這台電腦的區網 IP，例如 `http://192.168.1.195:3000`（`npm run dev` 啟動時印的 Network 網址）。`.env.local` 要：拿掉 `AUTH_URL`、`NEXT_PUBLIC_SUPABASE_URL` 改成 `http://<區網 IP>:54321`、加上 `DEV_ALLOWED_ORIGINS=<區網 IP>`，然後重開 `npm run dev`。IP 換了（換 Wi-Fi）就要跟著改。

登入頁有「開發者登入」（`DEV_LOGIN=1` 且開發模式才出現）：輸入暱稱就能登入，同名就是同一人。種子資料裡「小黑」是團主兼超級管理員、「阿華」是幹部，開團邀請碼 `DEVCODE1`。

沒設定 `RESEND_API_KEY` 時，驗證信與重設密碼信只印在 server log；沒設定 `LINE_CHANNEL_ACCESS_TOKEN` 時，LINE 通知也只印 log。

## 指令

| 指令 | 用途 |
| --- | --- |
| `npm test` | 單元測試＋整合測試（整合測試用 PGlite，不需要資料庫） |
| `npm run typecheck` / `npm run lint` | 型別檢查、lint |
| `npm run db:generate` | 改完 `db/schema.ts` 後產生 migration |
| `npm run db:migrate` | 套用 migration（會先 `create extension postgis`） |
| `npm run admin:grant -- <個人代碼或 email>` | 把某人設為超級管理員（才能產生開團邀請碼） |

## 程式結構

```
app/                     頁面與 server actions（權限檢查都在伺服器端）
  api/board/[id]         排點 API（讀取、操作），api/cron/daily 每日排程
db/schema.ts             資料表；db/migrations 為產生的 SQL
lib/                     純函式（有單元測試）：permissions、schedule、registration、board/*、level、color、notify
lib/server/              資料庫操作：registrations（遞補在交易中鎖場次）、board、sessions、payments、maintenance
tests/                   單元測試；tests/integration 為 PGlite 整合測試
```

## 部署（Vercel + Supabase）

1. **Supabase**：建專案，區域選 Tokyo（`ap-northeast-1`，離台灣最近）；Database → Extensions 開啟 `postgis`。
2. **資料表更新**：正式環境每次部署時，`vercel-build` 會先跑 `db:migrate` 再建置（migration 失敗就不會上線，舊版照常運作）。改 schema 時只要 `npm run db:generate` 產生 migration 並 commit。
3. **資料庫連線字串**（Project Settings → Database → Connection string）：
   - 程式用 **Transaction pooler**（port 6543）→ Vercel 的 `DATABASE_URL`（連線池大小寫死在 `db/index.ts`，不能設成 1，否則並行查詢會卡死）
   - 跑 migration 用 **Session pooler**（port 5432）：`DATABASE_URL=<session pooler> npm run db:migrate`
3. **Vercel**：匯入 GitHub repo，設定 `.env.example` 裡的環境變數（`AUTH_URL` 填正式網址，不要設 `DEV_LOGIN`）。`vercel.json` 已把函式放在東京（`hnd1`），並設定每天 03:00（台北）跑 `/api/cron/daily`，需設定 `CRON_SECRET`。
4. **第一位超級管理員**：自己先登入一次，再 `DATABASE_URL=<session pooler> npm run admin:grant -- <你的個人代碼>`。
5. 各登入方式的 callback URL：`https://<網域>/api/auth/callback/{google,line,facebook}`。Facebook 上線前要在 Meta 後台填隱私權政策網址（`/legal/privacy`）。
6. LINE Login channel 與 Messaging API channel 要在同一個 provider 底下，LINE 的 user id 才能直接拿來推播。

**安全**：migration `0002` 會關掉 Supabase 自動產生的 REST API（所有資料表開 RLS、收回 anon／authenticated 權限）。anon key 會送到瀏覽器（排點即時同步用），所以之後新增資料表也不要開放給這兩個角色。

## 實作時的決定（待確認）

需求沒寫清楚、我先用最單純做法的地方，列在這裡方便檢查：

- **人數調低**：不會把已正取的人降回候補，只是不再遞補，直到人數低於上限。
- **分批報名**：外部成員在自己的開放時間前不能報名（沒有做「先保留、到時間再放」）。各層級的延後時間以小時設定。
- **身分層級**：固定為幹部／一般成員／外部，還不能自訂層級（資料結構可擴充）。
- **程度限制**：SRS 放第二期、CLAUDE.md 放第一期，因為資料模型已有「待核准」，先做了。
- **自動上場**：只有預排第 1 組坐滿、且組內沒人在別的場上時才自動上場；否則場地維持空著。
- **排點建議**：名牌池等最久的人一定入選，其餘從前面幾位挑最符合模式、最少重複搭檔的組合。
- **場上的人拖到預排區**：視為「預排下一場」，不會把他從場上拿掉。
- **休息／離開**：會把人從預排組拿掉；回來時重新開始算等待時間。
- **移除固定成員**：未來場次的報名保留，只是不再算固定佔位。
- **加開一場**：建立後立即開放報名，需要「調整單一場次」權限。
- **開打前提醒**、網頁推播、語音播報以外的第二期通知都還沒做。
- **收費方式**：「場地加球錢均分」填的是總額（可留空），每人金額 = 總額 ÷ 當場正取人數（無條件進位）；「場地費＋自備球」的場地費是每人金額，球數是每人要帶幾顆。
- **頭像**：存在 Supabase Storage 的 `avatars` bucket（第一次上傳時自動建立，公開讀取）；瀏覽器先裁成正方形、縮到 512px。刪除帳號時一併刪除。
- 品牌 icon 是暫時的。
