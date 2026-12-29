const db = require('../db');
const vault = require('./cryptoVault');

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

// Kredensial kanal index disimpan per pemilik. Nilai dari database menang atas
// env, karena env hanya fallback untuk pemasangan satu pengguna.
const KEYS = {
  json: 'gsc_service_account_json',
  email: 'gsc_service_account_email',
  key: 'gsc_private_key',
  sitemap: 'gsc_sitemap_url',
};

const ENV = {
  json: () => process.env.GSC_SERVICE_ACCOUNT_JSON,
  email: () => process.env.GSC_SERVICE_ACCOUNT_EMAIL,
  key: () => process.env.GSC_PRIVATE_KEY,
  sitemap: () => process.env.GSC_SITEMAP_URL,
};

const GEMINI_KEYS = {
  api_key: 'gemini_api_key',
  model: 'gemini_model',
};

const GEMINI_ENV = {
  api_key: () => process.env.GEMINI_API_KEY,
  model: () => process.env.GEMINI_MODEL,
};

async function readRow(ownerId, key) {
  return db.get('SELECT value FROM settings WHERE key = ? AND owner_id = ?', [key, ownerId]);
}

async function writeRow(ownerId, key, value) {
  const now = new Date().toISOString();
  const existing = await readRow(ownerId, key);
  if (existing) {
    await db.run('UPDATE settings SET value = ?, updated_at = ? WHERE key = ? AND owner_id = ?', [value, now, key, ownerId]);
  } else {
    await db.run('INSERT INTO settings (key, owner_id, value, updated_at) VALUES (?, ?, ?, ?)', [key, ownerId, value, now]);
  }
}

// Mengembalikan nilai beserta asal tiap field: 'database', 'env', atau null.
async function field(ownerId, name, decrypt = false, keys = KEYS, envs = ENV) {
  const key = keys[name];
  const row = await readRow(ownerId, key);
  if (row?.value) {
    const stored = String(row.value);
    let value = stored;
    if (decrypt && vault.isEncrypted(stored)) {
      try {
        value = vault.decrypt(stored);
      } catch {
        return { value: null, source: 'database', error: 'Kredensial tersimpan tidak bisa dibuka (kunci enkripsi berubah)' };
      }
    }
    return { value: value || null, source: 'database' };
  }
  const env = envs[name]?.();
  return { value: env ? String(env) : null, source: env ? 'env' : null };
}

async function gscConfig(ownerId) {
  const [json, email, key, sitemap] = await Promise.all([
    field(ownerId, 'json', true),
    field(ownerId, 'email'),
    field(ownerId, 'key', true),
    field(ownerId, 'sitemap'),
  ]);
  return {
    json: json.value,
    email: email.value,
    key: key.value,
    sitemap_url: sitemap.value,
    encryption: vault.encryptionMode(),
    sources: {
      json: json.source,
      email: email.source,
      key: key.source,
      sitemap_url: sitemap.source,
    },
    error: json.error || key.error || null,
  };
}

async function saveGscConfig(ownerId, input = {}) {
  const clean = value => String(value ?? '').trim();
  const json = clean(input.json);
  const email = clean(input.email);
  const key = clean(input.key);
  const sitemap = clean(input.sitemap_url);

  if (json) await writeRow(ownerId, KEYS.json, vault.encrypt(json));
  if (email) await writeRow(ownerId, KEYS.email, email);
  if (key) await writeRow(ownerId, KEYS.key, vault.encrypt(key));
  if (sitemap) await writeRow(ownerId, KEYS.sitemap, sitemap);

  return gscConfig(ownerId);
}

async function clearGscConfig(ownerId) {
  for (const key of Object.values(KEYS)) {
    await db.run('DELETE FROM settings WHERE key = ? AND owner_id = ?', [key, ownerId]);
  }
  return gscConfig(ownerId);
}

// API key Gemini milik tiap pengguna: nilai dari database menang atas env,
// sehingga env hanya dipakai sebagai fallback pemasangan satu pengguna.
async function geminiConfig(ownerId) {
  const [apiKey, model] = await Promise.all([
    field(ownerId, 'api_key', true, GEMINI_KEYS, GEMINI_ENV),
    field(ownerId, 'model', false, GEMINI_KEYS, GEMINI_ENV),
  ]);
  const stored = apiKey.source === 'database';
  return {
    api_key: apiKey.value,
    has_key: Boolean(apiKey.value),
    stored,
    model: model.value || DEFAULT_GEMINI_MODEL,
    model_source: model.source,
    encryption: vault.encryptionMode(),
    sources: { api_key: apiKey.source, model: model.source },
    error: apiKey.error || null,
  };
}

async function saveGeminiConfig(ownerId, input = {}) {
  const clean = value => String(value ?? '').trim();
  const apiKey = clean(input.api_key);
  const model = clean(input.model);
  if (apiKey) await writeRow(ownerId, GEMINI_KEYS.api_key, vault.encrypt(apiKey));
  if (model) await writeRow(ownerId, GEMINI_KEYS.model, model);
  return geminiConfig(ownerId);
}

// Hanya menghapus nilai milik pengguna; fallback env tetap berlaku sesudahnya.
async function clearGeminiConfig(ownerId) {
  for (const key of Object.values(GEMINI_KEYS)) {
    await db.run('DELETE FROM settings WHERE key = ? AND owner_id = ?', [key, ownerId]);
  }
  return geminiConfig(ownerId);
}

// Petunjuk tanpa membocorkan nilai: cukup potongan yang tidak bisa dipakai ulang.
function maskHint(value) {
  const text = String(value || '');
  if (!text) return null;
  if (text.includes('@')) {
    const [user, domain] = text.split('@');
    return `${user.slice(0, 2)}***@${domain}`;
  }
  return `${text.slice(0, 4)}***`;
}

module.exports = {
  KEYS,
  GEMINI_KEYS,
  gscConfig,
  saveGscConfig,
  clearGscConfig,
  geminiConfig,
  saveGeminiConfig,
  clearGeminiConfig,
  maskHint,
};
