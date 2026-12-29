-- Auto-indexing tahap 1: kolom kanal index pada websites dan penanda artikel.
-- Semua kolom baru nullable agar baris lama tetap valid.

ALTER TABLE websites ADD COLUMN IF NOT EXISTS indexnow_key TEXT;
ALTER TABLE websites ADD COLUMN IF NOT EXISTS gsc_site_url TEXT;
ALTER TABLE websites ADD COLUMN IF NOT EXISTS gsc_sitemap_url TEXT;

ALTER TABLE articles ADD COLUMN IF NOT EXISTS content_fp TEXT;
ALTER TABLE articles ADD COLUMN IF NOT EXISTS needs_refresh INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS articles_needs_refresh_idx ON articles (owner_id, needs_refresh);
