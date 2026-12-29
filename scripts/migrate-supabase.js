require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL belum diset.');
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
});

// Semua migrasi ditulis idempoten (IF NOT EXISTS / DROP POLICY IF EXISTS),
// jadi menjalankan ulang seluruh berkas aman.
function migrationFiles() {
  const dir = path.join(__dirname, '..', 'supabase', 'migrations');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(name => name.endsWith('.sql'))
    .sort()
    .map(name => path.join(dir, name));
}

async function migrate() {
  for (const file of migrationFiles()) {
    const sql = fs.readFileSync(file, 'utf8');
    try {
      await pool.query(sql);
      console.log(`ok  supabase/migrations/${path.basename(file)}`);
    } catch (err) {
      console.error(`gagal supabase/migrations/${path.basename(file)}: ${err.message}`);
      throw err;
    }
  }
  const sql = fs.readFileSync(path.join(__dirname, '..', 'backend', 'postgres-schema.sql'), 'utf8');
  await pool.query(sql);
  console.log('ok  backend/postgres-schema.sql');
  console.log('Migration Supabase/PostgreSQL berhasil.');
  await pool.end();
}

migrate().catch(async err => {
  console.error('Migration gagal:', err.message);
  await pool.end();
  process.exit(1);
});
