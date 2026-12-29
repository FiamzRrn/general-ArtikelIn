const crypto = require('crypto');

// Google Search Console API memakai service account (JWT RS256). Kredensial
// dibaca ulang setiap panggilan karena bisa diubah lewat UI saat aplikasi jalan.
const SCOPE = 'https://www.googleapis.com/auth/webmasters';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const INSPECT_URL = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';
const WEBMASTERS_BASE = 'https://www.googleapis.com/webmasters/v3';

function normalizePem(key) {
  return String(key || '').replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim();
}

function repairPem(key) {
  const text = normalizePem(key);
  const header = /-----BEGIN ([A-Z ]+)-----/.exec(text);
  if (!header) return text;
  const label = header[1];
  if (/\n/.test(text)) return text;
  // Private key yang baris barunya hilang (mis. lewat query string) disusun ulang
  // per 64 karakter supaya tetap bisa dibaca OpenSSL.
  const body = text
    .replace(/-----BEGIN [A-Z ]+-----/g, '')
    .replace(/-----END [A-Z ]+-----/g, '')
    .replace(/\s+/g, '');
  const lines = body.match(/.{1,64}/g) || [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----`;
}

function tryParseJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

// Menerima JSON service account utuh, JSON base64, atau pasangan
// client_email + private_key. Mengembalikan null bila tidak lengkap.
function parseCredentials({ json, email, key } = {}) {
  let parsed = null;
  const rawJson = String(json || '').trim();
  if (rawJson) {
    parsed = tryParseJson(rawJson);
    if (!parsed) {
      const decoded = B64_SAFE.test(rawJson) ? Buffer.from(rawJson, 'base64').toString('utf8') : '';
      parsed = decoded ? tryParseJson(decoded) : null;
    }
    if (!parsed) return null;
  }
  const clientEmail = String(parsed?.client_email || email || '').trim();
  const privateKey = repairPem(parsed?.private_key || key || '');
  if (!clientEmail || !privateKey) return null;
  if (!/-----BEGIN [A-Z ]+-----/.test(privateKey)) return null;
  return {
    client_email: clientEmail,
    private_key: privateKey,
    project_id: parsed?.project_id || null,
  };
}

const B64_SAFE = /^[A-Za-z0-9+/=\s]+$/;

function base64url(input) {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Cache token per email service account: kredensial baru tidak memakai token lama.
const tokenCache = new Map();

async function accessToken(creds) {
  if (!creds) throw Object.assign(new Error('Kredensial Google Search Console belum dikonfigurasi'), { status: 400 });
  const cached = tokenCache.get(creds.client_email);
  if (cached && cached.expiresAt > Date.now() + 30_000) return cached.token;

  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64url(JSON.stringify({
    iss: creds.client_email,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  }));
  let signature;
  try {
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${header}.${claim}`);
    signature = signer.sign(creds.private_key).toString('base64')
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch (err) {
    throw Object.assign(new Error(`Private key service account tidak valid: ${err.message}`), { status: 400 });
  }

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claim}.${signature}`,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = body.error_description || body.error || `HTTP ${res.status}`;
    throw Object.assign(new Error(`Google menolak kredensial: ${detail}`), { status: res.status === 400 ? 400 : 502 });
  }
  tokenCache.set(creds.client_email, { token: body.access_token, expiresAt: Date.now() + (body.expires_in || 3600) * 1000 });
  if (tokenCache.size > 50) tokenCache.clear();
  return body.access_token;
}

async function loadCredentials(ownerId) {
  const store = require('./settingsStore');
  const config = await store.gscConfig(ownerId);
  return parseCredentials(config);
}

async function isConfigured(ownerId) {
  try {
    return Boolean(await loadCredentials(ownerId));
  } catch {
    return false;
  }
}

async function authorizedFetch(url, creds, options = {}) {
  let token;
  try {
    token = await accessToken(creds);
  } catch (err) {
    // Private key rusak / ditolak Google tidak boleh melempar ke handler HTTP:
    // pemanggil memperlakukannya sebagai kegagalan kanal biasa.
    return {
      status: err.status || 0,
      ok: false,
      data: { error: { message: err.message } },
      transportError: err.message,
    };
  }
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, ok: res.ok, data };
}

function permissionHint(res) {
  if (res.transportError) {
    return `Kredensial Search Console gagal dipakai: ${res.transportError}`;
  }
  if (res.status === 401 || res.status === 403) {
    const detail = typeof res.data === 'object' ? res.data?.error?.message || '' : '';
    return `Akses Search Console ditolak (${res.status}). Tambahkan email service account sebagai user pada property Search Console yang sesuai. ${detail}`.trim();
  }
  return `Search Console HTTP ${res.status}. ${typeof res.data === 'object' ? res.data?.error?.message || '' : res.data || ''}`.trim();
}

async function inspectUrl(url, siteUrl, ownerId) {
  const creds = await loadCredentials(ownerId);
  if (!creds) return { ok: false, configured: false, message: 'Google Search Console belum dikonfigurasi' };
  const res = await authorizedFetch(INSPECT_URL, creds, {
    method: 'POST',
    body: JSON.stringify({ inspectionUrl: url, siteUrl, languageCode: 'id' }),
  });
  if (!res.ok) return { ok: false, configured: true, status: res.status, message: permissionHint(res) };
  const result = res.data?.inspectionResult?.indexStatusResult || {};
  return {
    ok: true,
    configured: true,
    coverageState: result.coverageState || null,
    indexingState: result.indexingState || null,
    verdict: res.data?.inspectionResult?.indexStatusResult?.verdict || null,
    lastCrawlTime: result.lastCrawlTime || null,
    pageFetchState: result.pageFetchState || null,
    robotsTxtState: result.robotsTxtState || null,
  };
}

async function submitSitemap(sitemapUrl, siteUrl, ownerId) {
  const creds = await loadCredentials(ownerId);
  if (!creds) return { ok: false, configured: false, message: 'Google Search Console belum dikonfigurasi' };
  if (!sitemapUrl || !siteUrl) {
    return { ok: false, configured: true, message: 'URL sitemap atau property GSC belum diisi' };
  }
  const site = encodeURIComponent(siteUrl);
  const sitemap = encodeURIComponent(sitemapUrl);
  const res = await authorizedFetch(`${WEBMASTERS_BASE}/sites/${site}/sitemaps/${sitemap}`, creds, { method: 'PUT' });
  if (!res.ok) return { ok: false, configured: true, status: res.status, message: permissionHint(res) };
  return { ok: true, configured: true, sitemapUrl };
}

async function verifyAccess(siteUrl, ownerId) {
  const creds = await loadCredentials(ownerId);
  if (!creds) return { ok: false, configured: false, message: 'Google Search Console belum dikonfigurasi' };
  if (!siteUrl) return { ok: false, configured: true, message: 'URL property GSC belum diisi' };
  const res = await authorizedFetch(`${WEBMASTERS_BASE}/sites/${encodeURIComponent(siteUrl)}`, creds);
  if (!res.ok) return { ok: false, configured: true, status: res.status, message: permissionHint(res) };
  return {
    ok: true,
    configured: true,
    permissionLevel: res.data?.permissionLevel || null,
    siteUrl: res.data?.siteUrl || siteUrl,
    email: creds.client_email,
  };
}

module.exports = {
  parseCredentials,
  loadCredentials,
  isConfigured,
  inspectUrl,
  submitSitemap,
  verifyAccess,
  normalizePem,
  clearTokenCache(email) {
    if (email) tokenCache.delete(email);
    else tokenCache.clear();
  },
};
