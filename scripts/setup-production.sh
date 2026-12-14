#!/usr/bin/env bash
# 正式環境初始化：建立資料表，並把機密設定存進 Vercel（只問一次，畫面不顯示、不寫檔）
# 用法：scripts/setup-production.sh '<Supabase Session pooler 連線字串，密碼保留 [YOUR-...] 不用改>'
set -euo pipefail

SESSION_TEMPLATE="${1:-}"
if [[ "$SESSION_TEMPLATE" != *":5432/"* ]]; then
  echo "請把 Supabase 的 Session pooler 連線字串（結尾 :5432/postgres）當參數，用單引號包起來" >&2
  exit 1
fi

read -r -s -p "Supabase 資料庫密碼：" DB_PASSWORD; echo
read -r -s -p "Supabase anon key（Legacy API keys 裡的 anon public）：" ANON_KEY; echo
read -r -s -p "Supabase service_role key（Legacy API keys 裡的 service_role secret）：" SERVICE_KEY; echo

# 密碼裡的特殊字元要先編碼，連線字串才不會壞
ENCODED=$(DB_PASSWORD="$DB_PASSWORD" node -e 'process.stdout.write(encodeURIComponent(process.env.DB_PASSWORD))')
SESSION_URL=$(printf '%s' "$SESSION_TEMPLATE" | sed -E "s#:\[[^]]*\]@#:${ENCODED//&/\\&}@#")
TRANSACTION_URL="${SESSION_URL/:5432\//:6543/}"

echo "→ 建立資料表（migration）"
DATABASE_URL="$SESSION_URL" npm run --silent db:migrate

# 第三個參數 config：本來就會送到瀏覽器的值（NEXT_PUBLIC_*），不然 Vercel CLI 會停下來問
set_env() {
  vercel env rm "$1" --environment production --yes >/dev/null 2>&1 || true
  printf '%s' "$2" | vercel env add "$1" --environment production --type "${3:-secret}" >/dev/null
  vercel env ls --environment production 2>/dev/null | grep -q " $1 " || { echo "✗ Vercel：$1 沒有存進去" >&2; exit 1; }
  echo "✓ Vercel：$1"
}
echo "→ 存進 Vercel"
set_env DATABASE_URL "$TRANSACTION_URL"
# anon key 本來就公開（資料表已鎖住，anon 讀不到任何資料）
set_env NEXT_PUBLIC_SUPABASE_ANON_KEY "$ANON_KEY" config
set_env SUPABASE_SERVICE_ROLE_KEY "$SERVICE_KEY"

echo "完成。"
