#!/usr/bin/env bash
# 更新正式資料庫的資料表（新版程式需要新欄位時，推上 GitHub 之前先跑）
# 用法：scripts/migrate-production.sh '<Supabase Session pooler 連線字串，密碼保留 [YOUR-...] 不用改>'
set -euo pipefail

SESSION_TEMPLATE="${1:-}"
if [[ "$SESSION_TEMPLATE" != *":5432/"* ]]; then
  echo "請把 Supabase 的 Session pooler 連線字串（結尾 :5432/postgres）當參數，用單引號包起來" >&2
  exit 1
fi

read -r -s -p "Supabase 資料庫密碼：" DB_PASSWORD; echo

# 密碼裡的特殊字元要先編碼，連線字串才不會壞
ENCODED=$(DB_PASSWORD="$DB_PASSWORD" node -e 'process.stdout.write(encodeURIComponent(process.env.DB_PASSWORD))')
SESSION_URL=$(printf '%s' "$SESSION_TEMPLATE" | sed -E "s#:\[[^]]*\]@#:${ENCODED//&/\\&}@#")

echo "→ 更新正式資料庫"
DATABASE_URL="$SESSION_URL" npm run --silent db:migrate
echo "完成。"
