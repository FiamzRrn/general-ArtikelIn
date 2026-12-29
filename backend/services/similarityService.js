const db = require('../db');

// Deteksi artikel nyaris duplikat lewat shingle 5 kata + hash FNV-1a 32-bit.
// Fingerprint disimpan sebagai JSON array angka pada articles.content_fp.
const SHINGLE_SIZE = 5;

function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function normalizeText(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function shingles(html) {
  const words = normalizeText(html).split(' ').filter(Boolean);
  if (!words.length) return [];
  if (words.length < SHINGLE_SIZE) return [words.join(' ')];
  const out = [];
  for (let i = 0; i <= words.length - SHINGLE_SIZE; i++) {
    out.push(words.slice(i, i + SHINGLE_SIZE).join(' '));
  }
  return out;
}

function fingerprint(html) {
  return [...new Set(shingles(html).map(fnv1a))];
}

function parseFingerprint(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function jaccard(a, b) {
  const setA = a instanceof Set ? a : new Set(a);
  const setB = b instanceof Set ? b : new Set(b);
  if (!setA.size || !setB.size) return 0;
  let intersection = 0;
  for (const value of setA) if (setB.has(value)) intersection++;
  return intersection / (setA.size + setB.size - intersection);
}

function threshold() {
  const value = Number(process.env.SIMILARITY_THRESHOLD);
  return Number.isFinite(value) && value > 0 ? value : 0.6;
}

// Membandingkan artikel dengan artikel lain milik website/pemilik yang sama.
// Bila content_fp pembanding masih kosong, fingerprint dihitung saat itu juga.
async function findDuplicate(article, { excludeId = null, websiteId = null, ownerId = null } = {}) {
  const limit = Number(process.env.SIMILARITY_COMPARE_LIMIT) || 200;
  // node:sqlite menolak parameter undefined; scope yang tidak diketahui = null.
  const scope = websiteId ?? null;
  const owner = ownerId ?? null;
  const rows = await db.all(
    `SELECT id, title, keyword, content_fp, content_html FROM articles
     WHERE owner_id = ? AND (? IS NULL OR website_id = ?) AND id <> ?
     ORDER BY id DESC LIMIT ?`,
    [owner, scope, scope, excludeId || 0, limit]
  );
  const target = part => fingerprint(part);
  const own = new Set(
    Array.isArray(article.fp) && article.fp.length ? article.fp : target(article.content_html || article.content)
  );
  let best = null;
  for (const row of rows) {
    const other = new Set(parseFingerprint(row.content_fp).length ? parseFingerprint(row.content_fp) : target(row.content_html));
    const score = jaccard(own, other);
    if (!best || score > best.score) best = { id: row.id, title: row.title || row.keyword, score };
  }
  const limitValue = threshold();
  if (!best || best.score < limitValue) return { duplicate: false, score: best?.score || 0, threshold: limitValue };
  return {
    duplicate: true,
    score: Number(best.score.toFixed(3)),
    threshold: limitValue,
    articleId: best.id,
    title: best.title,
  };
}

async function saveFingerprint(articleId, html, ownerId = null) {
  const fp = JSON.stringify(fingerprint(html));
  if (ownerId) {
    await db.run('UPDATE articles SET content_fp = ? WHERE id = ? AND owner_id = ?', [fp, articleId, ownerId]);
  } else {
    await db.run('UPDATE articles SET content_fp = ? WHERE id = ?', [fp, articleId]);
  }
  return fp;
}

// Isi content_fp artikel lama secara bertahap (dipanggil dari cron).
async function backfillFingerprints(ownerId = null, limit = 20) {
  const rows = ownerId
    ? await db.all('SELECT id, content_html FROM articles WHERE owner_id = ? AND (content_fp IS NULL OR content_fp = \'\') LIMIT ?', [ownerId, limit])
    : await db.all('SELECT id, content_html FROM articles WHERE content_fp IS NULL OR content_fp = \'\' LIMIT ?', [limit]);
  for (const row of rows) {
    await saveFingerprint(row.id, row.content_html || '');
  }
  return rows.length;
}

module.exports = {
  SHINGLE_SIZE,
  fnv1a,
  normalizeText,
  shingles,
  fingerprint,
  jaccard,
  threshold,
  findDuplicate,
  saveFingerprint,
  backfillFingerprints,
};
