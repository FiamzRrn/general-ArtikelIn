-- Auto-indexing tahap 2: penyimpanan kunci/nilai per pemilik (kredensial GSC
-- terenkripsi) dan antrean pemantauan index.
--
-- Tabel settings tidak punya kolom id dan memakai gabungan (owner_id, key)
-- sebagai primary key, sehingga adapter Postgres tidak boleh menempelkan
-- "RETURNING id" pada INSERT ke tabel ini.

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

ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE index_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS settings_owner_policy ON settings;
CREATE POLICY settings_owner_policy ON settings
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS index_submissions_owner_policy ON index_submissions;
CREATE POLICY index_submissions_owner_policy ON index_submissions
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

-- Kredensial index hanya boleh dibaca lewat API backend, tidak langsung ke
-- Supabase dari browser.
REVOKE ALL ON settings FROM anon;
REVOKE ALL ON index_submissions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON index_submissions TO authenticated;
