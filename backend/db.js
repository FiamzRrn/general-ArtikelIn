const path = require('path');
const os = require('os');
const fs = require('fs');

if (process.env.DATABASE_URL) {
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
  });

  let position = 0;
  function toPostgres(sql) {
    position = 0;
    return sql.replace(/\?/g, () => `$${++position}`);
  }

  // Tabel seperti user_settings memakai primary key owner_id dan tidak punya
  // kolom id, jadi RETURNING id akan gagal. Cache daftar tabel ber-`id` sekali.
  let idTables = null;
  function tablesWithId() {
    if (!idTables) {
      idTables = pool.query(
        "SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'id'"
      ).then(result => new Set(result.rows.map(row => row.table_name)));
    }
    return idTables;
  }

  module.exports = {
    kind: 'postgres',
    pool,
    async get(sql, params = []) {
      const result = await pool.query(toPostgres(sql), params);
      return result.rows[0] || null;
    },
    async all(sql, params = []) {
      const result = await pool.query(toPostgres(sql), params);
      return result.rows;
    },
    async run(sql, params = []) {
      const pgSql = toPostgres(sql);
      const insert = /^\s*INSERT\b/i.test(pgSql);
      const hasReturning = /\bRETURNING\b/i.test(pgSql);
      let withReturn = pgSql;
      if (insert && !hasReturning && !/\bON\s+CONFLICT\b/i.test(pgSql)) {
        const table = /\bINTO\s+([a-zA-Z_][\w.]*)/i.exec(pgSql)?.[1]?.replace(/^public\./, '');
        const writable = table ? (await tablesWithId()).has(table) : false;
        if (writable) withReturn = `${pgSql} RETURNING id`;
      }
      const result = await pool.query(withReturn, params);
      return { changes: result.rowCount, lastInsertRowid: result.rows[0]?.id ?? null };
    },
  };
} else {
  const { DatabaseSync } = require('node:sqlite');
  const dataDir = process.env.VERCEL
    ? path.join(os.tmpdir(), 'seo-geo-studio')
    : path.join(__dirname, '..', 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const sqlite = new DatabaseSync(path.join(dataDir, 'studio.db'));
  sqlite.exec('PRAGMA foreign_keys = ON;');

  // Database lokal lama bisa tertinggal beberapa kolom (mis. generated_article_id)
  // padahal kode & skema sudah memakainya. Samakan kolom dulu sebelum skema jalan.
  const tableExists = (table) =>
    Boolean(sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?").get(table));
  const hasColumn = (table, column) =>
    sqlite.prepare(`PRAGMA table_info(${table})`).all().some(row => row.name === column);
  const EXPECTED_COLUMNS = {
    websites: {
      owner_id: 'TEXT', last_status: 'TEXT',
      indexnow_key: 'TEXT', gsc_site_url: 'TEXT', gsc_sitemap_url: 'TEXT',
    },
    articles: {
      owner_id: 'TEXT', meta_title: 'TEXT', meta_description: 'TEXT', seo_report: 'TEXT', wp_post_id: 'INTEGER', wp_link: 'TEXT', error: 'TEXT',
      content_fp: 'TEXT', needs_refresh: 'INTEGER DEFAULT 0',
    },
    article_jobs: { owner_id: 'TEXT', audience: 'TEXT', location: 'TEXT', generated_article_id: 'INTEGER', published_article_id: 'INTEGER', published_at: 'TEXT', error: 'TEXT' },
  };
  for (const [table, columns] of Object.entries(EXPECTED_COLUMNS)) {
    if (!tableExists(table)) continue;
    for (const [column, type] of Object.entries(columns)) {
      if (!hasColumn(table, column)) sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    }
  }

  sqlite.exec(fs.existsSync(path.join(__dirname, 'sqlite-schema.sql'))
    ? fs.readFileSync(path.join(__dirname, 'sqlite-schema.sql'), 'utf8')
    : '');

  module.exports = {
    kind: 'sqlite',
    async get(sql, params = []) {
      return sqlite.prepare(sql).get(...params);
    },
    async all(sql, params = []) {
      return sqlite.prepare(sql).all(...params);
    },
    async run(sql, params = []) {
      const result = sqlite.prepare(sql).run(...params);
      return { changes: result.changes, lastInsertRowid: result.lastInsertRowid };
    },
  };
}
