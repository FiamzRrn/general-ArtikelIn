const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const express = require('express');
const apiRouter = require('./routes/api');

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const REQUIRED_ENV = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'GEMINI_API_KEY'];
const missingEnv = REQUIRED_ENV.filter(key => !process.env[key]);
if (missingEnv.length && IS_PROD) {
  console.error(`Env wajib belum diset: ${missingEnv.join(', ')}`);
  process.exit(1);
}
if (missingEnv.length) {
  console.warn(`[peringatan] Env belum diset: ${missingEnv.join(', ')}. Login/generate tidak akan berfungsi.`);
}
if (IS_PROD && !process.env.CRON_SECRET) {
  console.error('CRON_SECRET wajib diset di produksi agar endpoint penjadwal tidak terbuka.');
  process.exit(1);
}
if (IS_PROD && !process.env.DATABASE_URL) {
  console.warn('[peringatan] DATABASE_URL kosong di produksi; data akan hilang setiap instance berhenti.');
}

function supabaseOrigins() {
  const base = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const origins = ['https://cdn.jsdelivr.net'];
  if (base) origins.push(base, base.replace(/^https:/, 'wss:'));
  return origins;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    `script-src 'self' ${supabaseOrigins().join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    `connect-src 'self' ${supabaseOrigins().join(' ')}`,
    "img-src 'self' data: https:",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '));
  next();
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, db: require('./db').kind, time: new Date().toISOString() });
});

app.use('/api', apiRouter);
app.use(express.static(path.join(__dirname, '..', 'frontend')));
app.use((req, res) => res.status(404).json({ error: 'Tidak ditemukan' }));

if (require.main === module) {
  app.listen(PORT, process.env.HOST || '0.0.0.0', () => {
    console.log(`Artikelin berjalan di http://localhost:${PORT}`);
  });
}
module.exports = app;
