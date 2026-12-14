import "server-only";
import { createClient } from "@supabase/supabase-js";
import { UserError } from "@/lib/errors";

const BUCKET = "avatars";
const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new UserError("還沒設定檔案儲存空間（Supabase）");
  return createClient(url, key, { auth: { persistSession: false } });
}

async function ensureBucket(client: ReturnType<typeof admin>) {
  const { error } = await client.storage.getBucket(BUCKET);
  if (!error) return;
  const created = await client.storage.createBucket(BUCKET, { public: true, fileSizeLimit: MAX_BYTES, allowedMimeTypes: TYPES });
  if (created.error && !/already exists/i.test(created.error.message)) throw created.error;
}

/** 上傳頭像，回傳公開網址；同一人的舊頭像一併刪除 */
export async function uploadAvatar(userId: string, file: File): Promise<string> {
  if (!TYPES.includes(file.type)) throw new UserError("只能上傳 JPG、PNG 或 WebP 圖片");
  if (file.size > MAX_BYTES) throw new UserError("圖片太大了（上限 2MB）");
  const client = admin();
  await ensureBucket(client);
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  // 檔名帶時間，換頭像時網址不同，避免被快取住
  const path = `${userId}/${Date.now()}.${ext}`;
  const { error } = await client.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  await removeAvatars(userId, path);
  return client.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** 刪除某人的頭像檔（可保留一個） */
export async function removeAvatars(userId: string, keep?: string) {
  const client = admin();
  const { data } = await client.storage.from(BUCKET).list(userId);
  const old = (data ?? []).map((f) => `${userId}/${f.name}`).filter((p) => p !== keep);
  if (old.length) await client.storage.from(BUCKET).remove(old);
}
