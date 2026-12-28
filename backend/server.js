const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const express = require('express');
const apiRouter = require('./routes/api');

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const REQUIRED_ENV = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'GEMINI_API_KEY'];
const missingEnv = () => REQUIRED_ENV.filter(key => !process.env[key]);

// Di serverless (Vercel) jangan process.exit: function tidak akan pernah bisa
// membalas, sehingga penyebabnya tidak terlihat. Laporkan lewat /api/health.
const IS_SERVERLESS = Boolean(process.env.VERCEL);

function checkEnv() {
  const missing = missingEnv();
  const problems = [];
  if (missing.length) problems.push(`env wajib belum diset: ${missing.join(', ')}`);
  if (IS_PROD && !process.env.CRON_SECRET) {
    problems.push('CRON_SECRET belum diset; endpoint penjadwal akan menolak semua permintaan');
  }
  if (IS_PROD && !process.env.DATABASE_URL) {
    problems.push('DATABASE_URL belum diset; data akan hilang setiap instance berhenti');
  }
  return problems;
}

const envProblems = checkEnv();
if (envProblems.length) {
  envProblems.forEach(p => console.error(`[konfigurasi] ${p}`));
  if (IS_PROD && !IS_SERVERLESS) process.exit(1);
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
  const problems = checkEnv();
  res.status(problems.length ? 503 : 200).json({
    ok: problems.length === 0,
    db: require('./db').kind,
    time: new Date().toISOString(),
    problems,
  });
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
