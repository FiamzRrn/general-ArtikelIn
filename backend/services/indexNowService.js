const crypto = require('crypto');

// IndexNow dipakai Bing, Yandex, Seznam, Naver. Google tidak memakainya.
const DEFAULT_ENDPOINT = 'https://api.indexnow.org/indexnow';
const KEY_PATTERN = /^[a-zA-Z0-9-]{8,128}$/;

function isValidKey(key) {
  return KEY_PATTERN.test(String(key || ''));
}

function generateKey() {
  return crypto.randomBytes(16).toString('hex');
}

// Kunci bersifat per domain: pakai milik website dulu, env hanya fallback.
function resolveKey(site) {
  const own = String(site?.indexnow_key || '').trim();
  if (own) return own;
  return String(process.env.INDEXNOW_KEY || '').trim();
}

function keyFileUrl(host, key, site) {
  const override = String(site?.indexnow_key_location || process.env.INDEXNOW_KEY_LOCATION || '').trim();
  if (override) return override.replace('{key}', key);
  const cleanHost = String(host || '').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return `https://${cleanHost}/${key}.txt`;
}

function hostOf(url) {
  try { return new URL(url).host; } catch { return ''; }
}

async function submitUrls(urls, site) {
  const list = (Array.isArray(urls) ? urls : [urls]).map(u => String(u || '').trim()).filter(Boolean);
  if (!list.length) return { ok: false, status: 400, message: 'Tidak ada URL untuk dikirim' };

  const key = resolveKey(site);
  if (!key) return { ok: false, status: 400, message: 'Kunci IndexNow belum diisi untuk website ini' };
  if (!isValidKey(key)) return { ok: false, status: 400, message: 'Kunci IndexNow tidak valid (8-128 huruf, angka, atau tanda hubung)' };

  const hosts = new Set(list.map(hostOf));
  if (hosts.size > 1) {
    return { ok: false, status: 400, message: 'Satu panggilan IndexNow hanya boleh untuk satu host' };
  }
  const host = [...hosts][0];
  if (!host) return { ok: false, status: 400, message: 'URL tidak valid' };

  const endpoint = String(process.env.INDEXNOW_ENDPOINT || DEFAULT_ENDPOINT).trim();
  const body = {
    host,
    key,
    keyLocation: keyFileUrl(host, key, site),
    urlList: list,
  };

  let res;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
    });
  } catch (err) {
    return { ok: false, status: 0, message: `Tidak bisa menghubungi IndexNow: ${err.message}` };
  }

  if (res.status === 200 || res.status === 202) {
    return { ok: true, status: res.status, submitted: list.length, host, keyLocation: body.keyLocation };
  }
  const text = (await res.text().catch(() => '')).slice(0, 300);
  const hint = res.status === 403
    ? 'Kunci ditolak IndexNow. Pastikan berkas kunci sudah diunggah di domain.'
    : res.status === 422
      ? 'URL tidak sesuai host atau kunci tidak cocok dengan berkas kunci.'
      : '';
  return { ok: false, status: res.status, message: `IndexNow HTTP ${res.status}. ${hint} ${text}`.trim() };
}

async function verifyKey(url, site) {
  const key = resolveKey(site);
  if (!key) return { ok: false, status: 400, message: 'Kunci IndexNow belum diisi untuk website ini' };
  const host = hostOf(url) || hostOf(site?.url);
  const fileUrl = /^https?:\/\//i.test(String(url || '')) ? String(url) : keyFileUrl(host, key, site);

  let res;
  try {
    res = await fetch(fileUrl, { redirect: 'follow' });
  } catch (err) {
    return { ok: false, status: 0, message: `Tidak bisa mengambil ${fileUrl}: ${err.message}`, keyFileUrl: fileUrl };
  }
  if (res.status === 404) {
    return {
      ok: false,
      status: 404,
      keyFileUrl: fileUrl,
      message: `Berkas kunci ${key}.txt belum ada di ${fileUrl}. Unggah berkas berisi kunci tersebut ke root domain.`,
    };
  }
  if (!res.ok) {
    return { ok: false, status: res.status, keyFileUrl: fileUrl, message: `Berkas kunci tidak bisa dibaca (HTTP ${res.status}) di ${fileUrl}` };
  }
  const text = (await res.text().catch(() => '')).trim();
  if (text !== key) {
    return {
      ok: false,
      status: 409,
      keyFileUrl: fileUrl,
      message: `Isi ${fileUrl} tidak sama dengan kunci tersimpan. Berkas harus berisi persis kunci IndexNow.`,
    };
  }
  return { ok: true, status: 200, keyFileUrl: fileUrl, message: `Berkas kunci ${key}.txt terverifikasi di ${fileUrl}` };
}

module.exports = { isValidKey, generateKey, resolveKey, keyFileUrl, submitUrls, verifyKey };
