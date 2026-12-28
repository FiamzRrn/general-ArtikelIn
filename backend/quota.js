const db = require('./db');

const DEFAULT_DAILY_GENERATE_LIMIT = Number(process.env.DEFAULT_DAILY_GENERATE_LIMIT) || 10;
const DEFAULT_POSTS_PER_DAY = Number(process.env.DEFAULT_POSTS_PER_DAY) || 3;
const BULK_MAX_KEYWORDS = Number(process.env.BULK_MAX_KEYWORDS) || 10;

const RATE_WINDOWS = {
  generate: { limit: Number(process.env.RATE_GENERATE_PER_MIN) || 6, windowMs: 60 * 1000 },
  bulk: { limit: Number(process.env.RATE_BULK_PER_MIN) || 2, windowMs: 60 * 1000 },
  write: { limit: Number(process.env.RATE_WRITE_PER_MIN) || 30, windowMs: 60 * 1000 },
};

// Penghitung in-memory per instance. Bukan sumber kebenaran (Vercel bisa punya
// banyak instance); kuota harian di usage_events yang menahan pemakaian nyata.
const buckets = new Map();

function rateLimit(kind, userId) {
  const config = RATE_WINDOWS[kind];
  if (!config) return { ok: true };
  const key = `${kind}:${userId}`;
  const now = Date.now();
  const hits = (buckets.get(key) || []).filter(t => now - t < config.windowMs);
  if (hits.length >= config.limit) {
    const retryAfter = Math.ceil((config.windowMs - (now - hits[0])) / 1000);
    return { ok: false, retryAfter };
  }
  hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) {
      if (!v.some(t => now - t < config.windowMs)) buckets.delete(k);
    }
  }
  return { ok: true };
}

function startOfDayUtc(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

async function getSettings(userId) {
  const row = await db.get('SELECT * FROM user_settings WHERE owner_id = ?', [userId]);
  return {
    audience: row?.audience || null,
    location: row?.location || null,
    timezone: row?.timezone || 'Asia/Jakarta',
    posts_per_day: row?.posts_per_day ?? DEFAULT_POSTS_PER_DAY,
    daily_generate_limit: row?.daily_generate_limit ?? DEFAULT_DAILY_GENERATE_LIMIT,
    contact_name: row?.contact_name || null,
    contact_phone: row?.contact_phone || null,
  };
}

async function usedToday(userId, kind = 'generate') {
  const row = await db.get(
    'SELECT COUNT(*) AS total FROM usage_events WHERE owner_id = ? AND kind = ? AND created_at >= ?',
    [userId, kind, startOfDayUtc()]
  );
  return Number(row?.total || 0);
}

async function checkQuota(userId, kind = 'generate') {
  const settings = await getSettings(userId);
  const used = await usedToday(userId, kind);
  const limit = settings.daily_generate_limit;
  return { allowed: used < limit, used, limit, remaining: Math.max(limit - used, 0) };
}

async function recordUsage(userId, { kind = 'generate', articleId = null, tokensIn = null, tokensOut = null } = {}) {
  await db.run(
    'INSERT INTO usage_events (owner_id, kind, article_id, tokens_in, tokens_out, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [userId, kind, articleId, tokensIn, tokensOut, new Date().toISOString()]
  );
}

module.exports = {
  BULK_MAX_KEYWORDS,
  DEFAULT_DAILY_GENERATE_LIMIT,
  DEFAULT_POSTS_PER_DAY,
  rateLimit,
  getSettings,
  usedToday,
  checkQuota,
  recordUsage,
};
