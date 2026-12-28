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
