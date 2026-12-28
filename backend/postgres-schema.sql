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
