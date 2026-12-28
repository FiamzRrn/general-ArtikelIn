const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const express = require('express');
const apiRouter = require('./routes/api');

const PORT = Number(process.env.PORT) || 3000;

const REQUIRED_ENV = ['SUPABASE_URL', 'SUPABASE_ANON_KEY'];
const missingEnv = REQUIRED_ENV.filter(key => !process.env[key]);
if (missingEnv.length) {
  console.warn(`[peringatan] Env belum diset: ${missingEnv.join(', ')}. Login tidak akan berfungsi.`);
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    db: require('./db').kind,
    time: new Date().toISOString(),
  });
});
app.use('/api', apiRouter);
app.use(express.static(path.join(__dirname, '..', 'frontend')));
app.use((req, res) => res.status(404).json({ error: 'Tidak ditemukan' }));

if (require.main === module) {
  app.listen(PORT, process.env.HOST || '0.0.0.0', () => {
    console.log(`SEO & GEO Studio berjalan di http://localhost:${PORT}`);
  });
}
module.exports = app;
