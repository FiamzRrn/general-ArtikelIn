-- Referensi skema Postgres/Supabase. Sumber kebenaran ada di
-- supabase/migrations/; file ini hanya rangkuman untuk dibaca manusia.
-- Identitas user dikelola Supabase Auth (auth.users), tanpa tabel users sendiri.

CREATE TABLE IF NOT EXISTS websites (
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  username TEXT NOT NULL,
  app_password TEXT NOT NULL,
  last_status TEXT,
  indexnow_key TEXT,
  gsc_site_url TEXT,
  gsc_sitemap_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS websites_owner_url_key ON websites (owner_id, url);
CREATE INDEX IF NOT EXISTS websites_owner_idx ON websites (owner_id);

CREATE TABLE IF NOT EXISTS articles (
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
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
  content_fp TEXT,
  needs_refresh INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS articles_owner_idx ON articles (owner_id);

CREATE TABLE IF NOT EXISTS article_jobs (
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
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
CREATE INDEX IF NOT EXISTS article_jobs_owner_idx ON article_jobs (owner_id);
CREATE INDEX IF NOT EXISTS article_jobs_due_idx ON article_jobs (status, scheduled_at);

CREATE TABLE IF NOT EXISTS settings (
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (owner_id, key)
);

CREATE TABLE IF NOT EXISTS index_submissions (
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  article_id BIGINT REFERENCES articles(id) ON DELETE SET NULL,
  website_id BIGINT REFERENCES websites(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  submit_state TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_check_at TIMESTAMPTZ,
  last_checked_at TIMESTAMPTZ,
  coverage_state TEXT,
  message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, url)
);
CREATE INDEX IF NOT EXISTS index_submissions_owner_idx ON index_submissions (owner_id, status);
CREATE INDEX IF NOT EXISTS index_submissions_due_idx ON index_submissions (status, next_check_at);
