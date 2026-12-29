const db = require('../db');
const indexNow = require('./indexNowService');
const gsc = require('./googleSearchConsole');
const settingsStore = require('./settingsStore');

// Status antrean index.
// pending     : sudah masuk antrean, belum dikirim
// submitted   : sudah dikirim ke minimal satu kanal
// indexed     : GSC menyatakan URL terindeks
// not_indexed : GSC sudah memeriksa tetapi belum terindeks
// unavailable : GSC belum dikonfigurasi, antrean tidak dijadwalkan ulang
const STATUSES = ['pending', 'submitted', 'indexed', 'not_indexed', 'unavailable'];

const DAY_MS = 24 * 60 * 60 * 1000;

function nowIso() {
  return new Date().toISOString();
}

function hostOf(url) {
  try { return new URL(url).host; } catch { return ''; }
}

// Urutan prioritas: kolom per website, lalu sitemap/URL dari kredensial GSC
// milik pemilik (settings), lalu env global, terakhir turunan dari host.
function siteUrlFor(site, config = null) {
  const explicit = String(site?.gsc_site_url || process.env.GSC_SITE_URL || '').trim();
  if (explicit) return explicit;
  const host = hostOf(site?.url || '');
  return host ? `https://${host}/` : '';
}

function sitemapUrlFor(site, config = null) {
  const override = String(site?.gsc_sitemap_url || config?.sitemap_url || process.env.GSC_SITEMAP_URL || '').trim();
  if (override) return override;
  const host = hostOf(site?.url || '');
  return host ? `https://${host}/sitemap_index.xml` : '';
}

// Website bisa saja sudah dihapus tetapi artikel/antreannya tersisa. Dalam
// kasus itu host diambil dari URL yang dikirim supaya kanal tetap bisa dipakai.
function pseudoSite(url) {
  const host = hostOf(url);
  return host ? { url: `https://${host}`, gsc_site_url: null, gsc_sitemap_url: null } : null;
}

function parseState(value) {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return { message: String(value) };
  }
}

// Beberapa varian pesan GSC memakai tanda kutip lurus maupun melengkung.
function classifyCoverage(coverageState) {
  const text = String(coverageState || '').toLowerCase();
  if (!text) return 'unknown';
  if (/^\s*submitted and indexed|^indexed/.test(text)) return 'indexed';
  if (text.includes('currently not indexed')) return 'not_indexed';
  if (text.includes('noindex')) return 'noindex';
  if (text.includes('not found') || text.includes('404')) return 'not_found';
  if (text.includes('error') || text.includes('blocked') || text.includes('excluded')) return 'excluded';
  return 'unknown';
}

async function getSite(websiteId, ownerId) {
  if (!websiteId) return null;
  return db.get('SELECT * FROM websites WHERE id = ? AND owner_id = ?', [websiteId, ownerId]);
}

async function getSubmission(ownerId, url) {
  return db.get('SELECT * FROM index_submissions WHERE owner_id = ? AND url = ?', [ownerId, url]);
}

// Masukkan/bangkitkan entri antrean. Dipanggil sebelum push agar
// submit_state tidak tertimpa nilai lama.
async function enqueue(ownerId, { url, articleId = null, websiteId = null } = {}) {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) throw Object.assign(new Error('URL wajib diisi'), { status: 400 });
  const existing = await getSubmission(ownerId, cleanUrl);
  if (existing) {
    await db.run(
      `UPDATE index_submissions SET article_id = COALESCE(?, article_id), website_id = COALESCE(?, website_id),
       status = ?, updated_at = ? WHERE id = ? AND owner_id = ?`,
      [articleId, websiteId, 'pending', nowIso(), existing.id, ownerId]
    );
    return existing.id;
  }
  const info = await db.run(
    `INSERT INTO index_submissions (owner_id, url, article_id, website_id, status, submit_state, attempts, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'pending', ?, 0, ?, ?)`,
    [ownerId, cleanUrl, articleId, websiteId, JSON.stringify({}), nowIso(), nowIso()]
  );
  return info.lastInsertRowid;
}

// Kirim ke IndexNow dan submit sitemap. Kegagalan di sini tidak boleh
// menggagalkan publikasi WordPress.
async function push(ownerId, url, websiteId) {
  const site = (await getSite(websiteId, ownerId)) || pseudoSite(url);
  const row = await getSubmission(ownerId, url);
  const state = parseState(row?.submit_state);
  const notes = [];

  let indexnowState = state.indexnow || 'skipped';
  const key = indexNow.resolveKey(site);
  if (key) {
    const result = await indexNow.submitUrls([url], site);
    indexnowState = result.ok ? 'ok' : 'failed';
    notes.push(result.ok
      ? `IndexNow menerima URL (HTTP ${result.status}).`
      : `IndexNow gagal: ${result.message}`);
  } else {
    notes.push('Kunci IndexNow belum diisi, kanal IndexNow dilewati.');
  }

  let gscState = state.gsc || 'skipped';
  const configured = await gsc.isConfigured(ownerId).catch(() => false);
  if (configured) {
    const config = await settingsStore.gscConfig(ownerId).catch(() => null);
    const sitemap = sitemapUrlFor(site, config);
    const siteUrl = siteUrlFor(site);
    const result = await gsc.submitSitemap(sitemap, siteUrl, ownerId).catch(err => ({ ok: false, message: err.message }));
    gscState = result.ok ? 'ok' : 'failed';
    notes.push(result.ok
      ? `Sitemap ${sitemap} dikirim ke Search Console.`
      : `Sitemap gagal dikirim: ${result.message}`);
  } else {
    notes.push('Kredensial Search Console belum dikonfigurasi, submit sitemap dilewati.');
  }

  const anyOk = indexnowState === 'ok' || gscState === 'ok';
  // Tanpa GSC tidak ada yang bisa memantau, jadi antrean ditandai unavailable
  // dan tidak dijadwalkan ulang agar tidak pernah macet.
  const nextStatus = anyOk ? 'submitted' : 'unavailable';
  const nextCheck = configured ? new Date(Date.now() + DAY_MS).toISOString() : null;

  await db.run(
    `UPDATE index_submissions SET submit_state = ?, status = ?, next_check_at = ?, updated_at = ?
     WHERE owner_id = ? AND url = ?`,
    [JSON.stringify({ indexnow: indexnowState, gsc: gscState, message: notes.join(' ') }), nextStatus, nextCheck, nowIso(), ownerId, url]
  );

  return { ok: anyOk, indexnow: indexnowState, gsc: gscState, message: notes.join(' ') || 'Tidak ada kanal index yang aktif.' };
}

// Inspeksi satu URL lewat URL Inspection API.
async function check(ownerId, url) {
  const row = await getSubmission(ownerId, url);
  if (!row) throw Object.assign(new Error('URL belum ada di antrean index'), { status: 404 });
  const site = await getSite(row.website_id, ownerId) || pseudoSite(url);
  const configured = await gsc.isConfigured(ownerId).catch(() => false);

  if (!configured) {
    await db.run(
      `UPDATE index_submissions SET status = 'unavailable', next_check_at = NULL, last_checked_at = ?, updated_at = ?
       WHERE id = ? AND owner_id = ?`,
      [nowIso(), nowIso(), row.id, ownerId]
    );
    return { ok: false, configured: false, status: 'unavailable', message: 'Google Search Console belum dikonfigurasi. Pemeriksaan index dilewati.' };
  }

  const siteUrl = siteUrlFor(site);
  if (!siteUrl) {
    return { ok: false, configured: true, status: row.status, message: 'URL property Search Console tidak bisa ditentukan. Isi GSC site URL pada website.' };
  }

  const result = await gsc.inspectUrl(url, siteUrl, ownerId);
  if (!result.ok) {
    await db.run('UPDATE index_submissions SET last_checked_at = ?, message = ?, updated_at = ? WHERE id = ? AND owner_id = ?',
      [nowIso(), result.message || 'Inspeksi gagal', nowIso(), row.id, ownerId]);
    return { ok: false, configured: true, status: row.status, message: result.message };
  }

  const attempts = Number(row.attempts || 0) + 1;
  const kind = classifyCoverage(result.coverageState);
  const indexed = kind === 'indexed';
  const status = indexed ? 'indexed' : 'not_indexed';
  const nextCheck = new Date(Date.now() + DAY_MS).toISOString();

  await db.run(
    `UPDATE index_submissions SET status = ?, attempts = ?, coverage_state = ?, message = ?,
     last_checked_at = ?, next_check_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?`,
    [status, attempts, result.coverageState || null, result.message || null, nowIso(), nextCheck, nowIso(), row.id, ownerId]
  );

  if (row.article_id) {
    if (indexed) {
      await db.run('UPDATE articles SET needs_refresh = 0, updated_at = ? WHERE id = ? AND owner_id = ?', [nowIso(), row.article_id, ownerId]);
    } else if (attempts >= 2 && kind === 'not_indexed') {
      // Sudah dua kali diperiksa dan masih "Crawled - currently not indexed":
      // konten perlu diperbarui agar punya alasan untuk dirayapi ulang.
      await db.run('UPDATE articles SET needs_refresh = 1, updated_at = ? WHERE id = ? AND owner_id = ?', [nowIso(), row.article_id, ownerId]);
    }
  }

  return {
    ok: true,
    configured: true,
    status,
    coverageState: result.coverageState,
    indexingState: result.indexingState,
    verdict: result.verdict,
    lastCrawlTime: result.lastCrawlTime,
    message: result.coverageState
      ? `Status GSC: ${result.coverageState}${result.lastCrawlTime ? ` (crawl terakhir ${result.lastCrawlTime})` : ''}`
      : 'Google belum memberi status coverage untuk URL ini.',
  };
}

// Dipanggil dari cron: periksa maksimal `limit` URL yang jatuh tempo.
async function processDue(limit = 2, ownerId = null) {
  const due = ownerId
    ? await db.all(
      `SELECT * FROM index_submissions WHERE owner_id = ? AND status <> 'unavailable'
       AND next_check_at IS NOT NULL AND next_check_at <= ? ORDER BY next_check_at ASC LIMIT ?`,
      [ownerId, nowIso(), limit])
    : await db.all(
      `SELECT * FROM index_submissions WHERE status <> 'unavailable'
       AND next_check_at IS NOT NULL AND next_check_at <= ? ORDER BY next_check_at ASC LIMIT ?`,
      [nowIso(), limit]);

  const results = [];
  for (const row of due) {
    try {
      const result = await check(row.owner_id, row.url);
      results.push({ url: row.url, status: result.status, message: result.message });
    } catch (err) {
      await db.run('UPDATE index_submissions SET next_check_at = ?, updated_at = ? WHERE id = ?',
        [new Date(Date.now() + DAY_MS).toISOString(), nowIso(), row.id]);
      results.push({ url: row.url, failed: err.message });
    }
  }
  return results;
}

async function stats(ownerId) {
  const total = async (where = '') =>
    Number((await db.get(`SELECT COUNT(*) n FROM index_submissions WHERE owner_id = ?${where}`, [ownerId]))?.n || 0);

  const indexnowSites = Number((await db.get(
    "SELECT COUNT(*) n FROM websites WHERE owner_id = ? AND indexnow_key IS NOT NULL AND indexnow_key <> ''", [ownerId]))?.n || 0);
  const needsRefresh = Number((await db.get(
    'SELECT COUNT(*) n FROM articles WHERE owner_id = ? AND needs_refresh = 1', [ownerId]))?.n || 0);

  return {
    total: await total(),
    indexed: await total(" AND status = 'indexed'"),
    notIndexed: await total(" AND status = 'not_indexed'"),
    pending: await total(" AND status IN ('pending','submitted')"),
    unavailable: await total(" AND status = 'unavailable'"),
    needsRefresh,
    configured: {
      gsc: await gsc.isConfigured(ownerId).catch(() => false),
      indexnowSites,
      indexnowEnv: Boolean(String(process.env.INDEXNOW_KEY || '').trim()),
      indexnow: indexnowSites > 0 || Boolean(String(process.env.INDEXNOW_KEY || '').trim()),
    },
  };
}

// Hook setelah publikasi WordPress. Tidak pernah melempar error supaya
// publish tetap sukses walau kanal index bermasalah.
async function afterPublish(article) {
  const url = String(article?.wp_link || '').trim();
  if (!url || !article?.owner_id) return { ok: false, skipped: true, message: 'Artikel belum punya URL publik' };
  try {
    await enqueue(article.owner_id, { url, articleId: article.id, websiteId: article.website_id });
    return await push(article.owner_id, url, article.website_id);
  } catch (err) {
    console.error('[index] afterPublish gagal:', err.message);
    return { ok: false, message: err.message };
  }
}

module.exports = {
  STATUSES,
  classifyCoverage,
  siteUrlFor,
  sitemapUrlFor,
  enqueue,
  push,
  check,
  processDue,
  stats,
  afterPublish,
};
