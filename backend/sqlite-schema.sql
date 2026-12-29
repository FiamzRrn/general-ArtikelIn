-- Skema mode lokal (SQLite). Identitas user dikelola Supabase Auth, jadi tidak
-- ada tabel users di sini: owner_id menyimpan auth.users.id sebagai TEXT.
CREATE TABLE IF NOT EXISTS websites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  username TEXT NOT NULL,
  app_password TEXT NOT NULL,
  last_status TEXT,
  indexnow_key TEXT,
  gsc_site_url TEXT,
  gsc_sitemap_url TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS websites_owner_url_key ON websites (owner_id, url);
CREATE INDEX IF NOT EXISTS websites_owner_idx ON websites (owner_id);

CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL,
  website_id INTEGER REFERENCES websites(id) ON DELETE SET NULL,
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
  wp_post_id INTEGER,
  wp_link TEXT,
  error TEXT,
  content_fp TEXT,
  needs_refresh INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS articles_owner_idx ON articles (owner_id);

CREATE TABLE IF NOT EXISTS article_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL,
  website_id INTEGER REFERENCES websites(id) ON DELETE SET NULL,
  keyword TEXT NOT NULL,
  audience TEXT,
  location TEXT,
  scheduled_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  generated_article_id INTEGER REFERENCES articles(id) ON DELETE SET NULL,
  published_article_id INTEGER,
  published_at TEXT,
  error TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS article_jobs_owner_idx ON article_jobs (owner_id);
CREATE INDEX IF NOT EXISTS article_jobs_due_idx ON article_jobs (status, scheduled_at);

CREATE TABLE IF NOT EXISTS usage_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  article_id INTEGER,
  tokens_in INTEGER,
  tokens_out INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS usage_events_owner_day_idx ON usage_events (owner_id, kind, created_at);

-- Penyimpanan kunci/nilai per pemilik: kredensial GSC terenkripsi dan
-- preferensi kanal index. Tidak punya kolom id (lihat heuristik RETURNING id).
CREATE TABLE IF NOT EXISTS settings (
  owner_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT,
  updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (owner_id, key)
);

-- Antrean + hasil pemantauan index per URL.
CREATE TABLE IF NOT EXISTS index_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL,
  url TEXT NOT NULL,
  article_id INTEGER,
  website_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  submit_state TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_check_at TEXT,
  last_checked_at TEXT,
  coverage_state TEXT,
  message TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  UNIQUE (owner_id, url)
);
CREATE INDEX IF NOT EXISTS index_submissions_owner_idx ON index_submissions (owner_id, status);
CREATE INDEX IF NOT EXISTS index_submissions_due_idx ON index_submissions (status, next_check_at);

CREATE TABLE IF NOT EXISTS user_settings (
  owner_id TEXT PRIMARY KEY,
  audience TEXT,
  location TEXT,
  timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
  posts_per_day INTEGER NOT NULL DEFAULT 3,
  daily_generate_limit INTEGER NOT NULL DEFAULT 10,
  contact_name TEXT,
  contact_phone TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
