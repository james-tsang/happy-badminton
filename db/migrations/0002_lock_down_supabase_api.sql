-- 關閉 Supabase 自動產生的 REST／GraphQL 存取。
-- 程式用 DATABASE_URL 直接連線（資料表擁有者，不受 RLS 限制），完全不用 Supabase API；
-- anon key 會送到瀏覽器（排點即時同步用），所以 anon／authenticated 不能碰任何資料表。
DO $$
DECLARE t record;
BEGIN
  -- 每張表開 RLS、不給任何 policy：就算權限沒收乾淨也讀不到
  -- 只處理我們自己的表（PostGIS 的 spatial_ref_sys 屬於系統帳號，內容是公開的座標系統參考資料）
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tableowner = current_user LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;

  -- 只有 Supabase 才有這兩個角色（測試用的 PGlite 沒有）
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;
    -- 之後新建的表也一樣
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
  END IF;
END $$;
