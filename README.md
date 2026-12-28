# Artikelin

Aplikasi web untuk membuat artikel SEO/GEO dengan Gemini, memeriksa skor SEO/GEO, dan mengirimnya sebagai draft ke WordPress. Satu instalasi melayani banyak pengguna: setiap pengguna mendaftar sendiri dan hanya bisa melihat datanya sendiri.

## Stack

- Node.js 22.13+
- Express 4
- Supabase (Auth + Postgres)
- Google Gemini API

## Arsitektur multi-user

- Identitas dikelola **Supabase Auth**. Aplikasi tidak menyimpan password.
- Setiap baris di `websites`, `articles`, dan `article_jobs` punya `owner_id` berisi `auth.users.id`.
- Semua query backend difilter `owner_id`, dan RLS di Supabase menolak akses lintas pengguna dari browser.
- Token akses dikirim frontend sebagai header `Authorization: Bearer <access_token>`.
  Tidak ada cookie sesi, jadi tidak ada risiko CSRF.

## Persyaratan

- Node.js 22.13 atau lebih baru
- Project Supabase (Auth + Postgres)
- Gemini API key
- WordPress Application Password per situs (diisi pengguna lewat UI)

## Setup lokal

```powershell
npm.cmd install
Copy-Item .env.example .env
npm.cmd start
```

Buka `http://localhost:3000`.

Isi `.env` minimal: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, dan `GEMINI_API_KEY`.
Tanpa `DATABASE_URL`, aplikasi memakai SQLite lokal di `data/studio.db` (cukup untuk mencoba UI).

## Setup Supabase

1. Buat project di [supabase.com](https://supabase.com).
2. Jalankan migrasi di `supabase/migrations/` (lewat `supabase db push` atau SQL Editor, urut dari nama file terlama).
3. Salin dari **Project Settings > API**: `URL` → `SUPABASE_URL`, `anon public` → `SUPABASE_ANON_KEY`.
4. Salin dari **Project Settings > Database > Connection string**: `DATABASE_URL`.
5. Di **Authentication > Providers > Email**, aktifkan konfirmasi email untuk pendaftaran terbuka.
6. Di **Authentication > URL Configuration**, isi `Site URL` dengan domain aplikasi dan tambahkan `https://<domain>/reset-password.html` ke Redirect URLs.

## Environment

| Variabel | Wajib | Keterangan |
| --- | --- | --- |
| `SUPABASE_URL` | ya | URL project Supabase |
| `SUPABASE_ANON_KEY` | ya | Anon key, aman dikirim ke browser |
| `SUPABASE_SERVICE_ROLE_KEY` | tidak | Hanya untuk tugas admin di server; jangan pernah dikirim ke browser |
| `DATABASE_URL` | produksi | Connection string Postgres. Kosong = SQLite lokal |
| `GEMINI_API_KEY` | ya | Kunci Gemini |
| `CRON_SECRET` | ya | Rahasia endpoint `/api/cron/process-scheduled` |
| `HOST` | tidak | Default `0.0.0.0` |
| `PORT` | tidak | Default `3000` |

## Endpoint

Semua endpoint di bawah `/api` dan selain `/api/health`, `/api/realtime/config`, `/api/auth/me`, dan `/api/cron/process-scheduled` memerlukan header `Authorization: Bearer <token>`.

- `GET /api/health` — status server dan mode database
- `GET /api/realtime/config` — URL dan anon key untuk klien Supabase
- `GET /api/auth/me` — profil pengguna dari token
- `GET|POST /api/websites`, `POST /api/websites/:id/test`, `DELETE /api/websites/:id`
- `POST /api/articles/generate`, `POST /api/articles/generate-bulk`
- `GET /api/articles`, `GET|PUT /api/articles/:id`, `POST /api/articles/:id/draft`, `POST /api/articles/:id/sync-yoast`
- `GET /api/jobs`, `GET /api/dashboard`
- `POST /api/cron/process-scheduled` — dipanggil penjadwal eksternal dengan `Authorization: Bearer <CRON_SECRET>`

## Deploy ke Vercel

1. Import repo, framework preset: **Other**.
2. Tambahkan environment variables di atas.
3. Isi `DATABASE_URL` dengan connection string Supabase (pakai port `6543` untuk pooler).
4. Atur jadwal pemanggilan `/api/cron/process-scheduled` (misalnya Vercel Cron tiap 5 menit) dengan header `Authorization: Bearer $CRON_SECRET`.

## Catatan keamanan

- Jangan commit `.env`, `data/`, atau `node_modules/`.
- `app_password` WordPress disimpan di database. Batasi akses langsung ke Postgres; RLS sudah menolak role `anon`.
- Gunakan Application Password WordPress, bukan password login utama.
- Rotasi `GEMINI_API_KEY`, `DATABASE_URL`, dan `CRON_SECRET` bila pernah terekspos.
