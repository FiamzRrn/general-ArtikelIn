// Verifikasi token dilakukan Supabase Auth (endpoint /auth/v1/user), bukan di sini.
// Dengan begitu kunci/tanda tangan JWT tidak pernah disentuh kode aplikasi.

function supabaseBase() {
  return String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
}

function bearerToken(req) {
  const match = /^Bearer\s+(.+)$/i.exec((req.get('authorization') || '').trim());
  return match ? match[1].trim() : null;
}

// Cookie lama berisi "<id>.<exp>.<hmac>" dan bukan token Supabase, jadi dibuang.
function cookieToken(req) {
  const pair = (req.headers.cookie || '')
    .split(';').map(v => v.trim()).find(v => v.startsWith('studio_auth='));
  if (!pair) return null;
  const raw = decodeURIComponent(pair.slice(pair.indexOf('=') + 1));
  return raw.split('.').length === 3 ? raw : null;
}

const CACHE_TTL_MS = 60 * 1000;
const tokenCache = new Map();

async function fetchUser(token) {
  const cached = tokenCache.get(token);
  if (cached && cached.expiresAt > Date.now()) return cached.user;

  const base = supabaseBase();
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!base || !anonKey) throw new Error('SUPABASE_URL / SUPABASE_ANON_KEY belum diset');

  const res = await fetch(`${base}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;

  const body = await res.json();
  if (!body?.id) return null;

  const user = { id: body.id, email: body.email || null };
  if (tokenCache.size > 1000) tokenCache.clear();
  tokenCache.set(token, { user, expiresAt: Date.now() + CACHE_TTL_MS });
  return user;
}

async function readUser(req) {
  const token = bearerToken(req) || cookieToken(req);
  if (!token) return null;
  try {
    return await fetchUser(token);
  } catch {
    return null;
  }
}

async function requireUser(req, res, next) {
  const user = await readUser(req);
  if (!user) return res.status(401).json({ error: 'Belum login' });
  req.user = user;
  req.userId = user.id;
  return next();
}

module.exports = { requireUser, readUser };
