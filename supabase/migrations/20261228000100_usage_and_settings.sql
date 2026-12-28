-- Fase 2: kuota pemakaian + pengaturan per user.
-- Pendaftaran terbuka dengan satu GEMINI_API_KEY bersama, jadi setiap generate
-- harus tercatat agar bisa dibatasi per user.

CREATE TABLE IF NOT EXISTS usage_events (
  id BIGSERIAL PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  article_id BIGINT,
  tokens_in INTEGER,
  tokens_out INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS usage_events_owner_day_idx ON usage_events (owner_id, kind, created_at DESC);

CREATE TABLE IF NOT EXISTS user_settings (
  owner_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  audience TEXT,
  location TEXT,
  timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
  posts_per_day INTEGER NOT NULL DEFAULT 3,
  daily_generate_limit INTEGER NOT NULL DEFAULT 10,
  contact_name TEXT,
  contact_phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE usage_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS usage_events_owner_policy ON usage_events;
CREATE POLICY usage_events_owner_policy ON usage_events
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS user_settings_owner_policy ON user_settings;
CREATE POLICY user_settings_owner_policy ON user_settings
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

REVOKE ALL ON usage_events FROM anon;
REVOKE ALL ON user_settings FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON usage_events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_settings TO authenticated;
