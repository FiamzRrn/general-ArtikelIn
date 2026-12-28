-- Penggunaan umum (multi-user): setiap baris dimiliki satu auth.users.id.
-- Backend memakai koneksi Postgres langsung (melewati RLS); RLS di sini
-- mengamankan akses via anon key / supabase-js dari browser.

-- 1. Tabel dasar (aman dijalankan di proyek Supabase baru).
CREATE TABLE IF NOT EXISTS websites (
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  username TEXT NOT NULL,
  app_password TEXT NOT NULL,
  last_status TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS articles (
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  website_id BIGINT REFERENCES websites(id) ON DELETE SET NULL,
  keyword TEXT NOT NULL,
  title TEXT,
  meta_title TEXT,
  meta_description TEXT,
  slug TEXT,
  content_html TEXT,
  seo_score INTEGER,
  geo_score INTEGER,
  seo_report TEXT,
  status TEXT NOT NULL DEFAULT 'generated',
  wp_post_id BIGINT,
  wp_link TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS article_jobs (
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  website_id BIGINT REFERENCES websites(id) ON DELETE SET NULL,
  keyword TEXT NOT NULL,
  audience TEXT,
  location TEXT,
  scheduled_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  generated_article_id BIGINT REFERENCES articles(id) ON DELETE SET NULL,
  published_article_id BIGINT,
  published_at TIMESTAMPTZ,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Kolom pemilik untuk proyek lama (nullable dulu agar data bisa di-backfill).
ALTER TABLE websites      ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE articles      ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE article_jobs  ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

-- 3. Backfill: data lama tanpa pemilik diserahkan ke akun paling awal.
DO $$
DECLARE
  fallback UUID;
BEGIN
  SELECT id INTO fallback FROM auth.users ORDER BY created_at ASC LIMIT 1;
  IF fallback IS NULL THEN
    RAISE NOTICE 'Belum ada user di auth.users; lewati backfill owner_id.';
    RETURN;
  END IF;

  UPDATE websites     SET owner_id = fallback WHERE owner_id IS NULL;
  UPDATE articles     SET owner_id = fallback WHERE owner_id IS NULL;
  UPDATE article_jobs SET owner_id = COALESCE(
    (SELECT a.owner_id FROM articles a WHERE a.id = article_jobs.generated_article_id),
    (SELECT w.owner_id FROM websites w WHERE w.id = article_jobs.website_id),
    fallback
  ) WHERE owner_id IS NULL;
END $$;

-- 4. Satu URL WordPress hanya boleh sekali per pemilik.
CREATE UNIQUE INDEX IF NOT EXISTS websites_owner_url_key ON websites (owner_id, url);

-- 5. Index untuk query yang selalu difilter pemilik.
CREATE INDEX IF NOT EXISTS websites_owner_idx      ON websites (owner_id, id DESC);
CREATE INDEX IF NOT EXISTS articles_owner_idx      ON articles (owner_id, id DESC);
CREATE INDEX IF NOT EXISTS article_jobs_owner_idx  ON article_jobs (owner_id, scheduled_at);
CREATE INDEX IF NOT EXISTS article_jobs_due_idx    ON article_jobs (status, scheduled_at);

-- 6. RLS: pemilik hanya melihat dan mengubah barisnya sendiri.
ALTER TABLE websites     ENABLE ROW LEVEL SECURITY;
ALTER TABLE articles     ENABLE ROW LEVEL SECURITY;
ALTER TABLE article_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS websites_owner_all ON websites;
CREATE POLICY websites_owner_all ON websites
  FOR ALL TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS articles_owner_all ON articles;
CREATE POLICY articles_owner_all ON articles
  FOR ALL TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS article_jobs_owner_all ON article_jobs;
CREATE POLICY article_jobs_owner_all ON article_jobs
  FOR ALL TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

-- 7. Cabut akses anon sepenuhnya.
REVOKE ALL ON websites     FROM anon;
REVOKE ALL ON articles     FROM anon;
REVOKE ALL ON article_jobs FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON websites     TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON articles     TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON article_jobs TO authenticated;

-- 8. Tabel users lama tidak dipakai lagi (auth.users menggantikannya).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'users') THEN
    EXECUTE 'REVOKE ALL ON users FROM anon';
    EXECUTE 'REVOKE ALL ON users FROM authenticated';
  END IF;
END $$;
