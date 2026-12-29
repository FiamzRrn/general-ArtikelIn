# Artikelin

Aplikasi web untuk membuat artikel SEO/GEO dengan Gemini, memeriksa skor SEO/GEO, dan mengirimnya sebagai draft ke WordPress. Satu instalasi melayani banyak pengguna: setiap pengguna mendaftar sendiri dan hanya bisa melihat datanya sendiri.

## Stack

- Node.js 22.13+
- Express 4
- Supabase (Auth + Postgres)
- Google Gemini API
- IndexNow + Google Search Console API (kanal index)

## Arsitektur multi-user

- Identitas dikelola **Supabase Auth**. Aplikasi tidak menyimpan password.
- Setiap baris di `websites`, `articles`, dan `article_jobs` punya `owner_id` berisi `auth.users.id`.
- Semua query backend difilter `owner_id`, dan RLS di Supabase menolak akses lintas pengguna dari browser.
- Token akses dikirim frontend sebagai header `Authorization: Bearer <access_token>`.
  Tidak ada cookie sesi, jadi tidak ada risiko CSRF.
- Baris di `settings` dan `index_submissions` juga membawa `owner_id`, sehingga
  kredensial Search Console dan antrean index terpisah per pengguna.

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

Isi `.env` minimal: `SUPABASE_URL` dan `SUPABASE_ANON_KEY`.
`GEMINI_API_KEY` boleh dikosongkan: setiap pengguna mengisi API key Gemini-nya sendiri
lewat **Pengaturan > API Key Gemini** (disimpan terenkripsi per akun). Env hanya
dipakai sebagai fallback bila key akun belum ada, misalnya untuk pemasangan satu pengguna.
Tanpa `DATABASE_URL`, aplikasi memakai SQLite lokal di `data/studio.db` (cukup untuk mencoba UI).

## Setup Supabase

1. Buat project di [supabase.com](https://supabase.com).
2. Jalankan migrasi di `supabase/migrations/` (lewat `npm run supabase:push` atau SQL Editor, urut dari nama file terlama).
   Alternatif cepat: `npm run migrate:supabase` menerapkan `backend/postgres-schema.sql` langsung ke `DATABASE_URL`.
3. Salin dari **Project Settings > API** (URL) dan **Project Settings > API Keys > Publishable key**: `URL` → `SUPABASE_URL`, `sb_publishable_...` → `SUPABASE_ANON_KEY`.
4. Salin dari tombol **Connect** di dashboard > **Transaction pooler** (port `6543`): `DATABASE_URL`.
5. Di **Authentication > Providers > Email**, aktifkan konfirmasi email untuk pendaftaran terbuka.
6. Di **Authentication > URL Configuration**, isi `Site URL` dengan domain aplikasi dan tambahkan `https://<domain>/reset-password.html` ke Redirect URLs.

## Login dengan akun Google

Login Google memakai OAuth Supabase, jadi tidak ada kode OAuth di aplikasi ini.

1. Buka [Google Cloud Console](https://console.cloud.google.com/apis/credentials) > **Create credentials** > **OAuth client ID** > tipe **Web application**.
2. Tambahkan **Authorized redirect URI**: `https://bhnknmajwxqrrmsrfaxq.supabase.co/auth/v1/callback`.
   Redirect ini milik Supabase, bukan domain aplikasi.
3. Salin **Client ID** dan **Client secret**.
4. Di dashboard Supabase > **Authentication > Providers > Google**: aktifkan provider, tempel Client ID + Client secret, simpan.
5. Di **Authentication > URL Configuration**:
   - `Site URL` = domain aplikasi produksi, misalnya `https://artikelin.example.com`.
   - `Redirect URLs` harus memuat setiap origin yang boleh dituju balik, misalnya
     `https://artikelin.example.com/**` dan `http://localhost:3000/**`.
   Tanpa entri ini Google mengembalikan `redirect_uri_mismatch` atau Supabase
   menolak redirect dan pengguna terlempar kembali ke halaman login.
6. Buka aplikasi, klik **Masuk dengan Google**. Frontend memanggil
   `signInWithOAuth({ provider: 'google', redirectTo: origin + pathname })`,
   lalu saat kembali mendeteksi `?code=`, `#access_token`, atau `?error` dan
   membersihkan URL dengan `history.replaceState`.

Catatan: tombol Google hanya muncul bila `SUPABASE_URL` dan `SUPABASE_ANON_KEY` terisi.
Bila provider Google belum diaktifkan di Supabase, Supabase mengembalikan error
`provider is not enabled` dan pesan itu ditampilkan di halaman login.

## Environment

| Variabel | Wajib | Keterangan |
| --- | --- | --- |
| `SUPABASE_URL` | ya | URL project Supabase |
| `SUPABASE_ANON_KEY` | ya | Publishable key (`sb_publishable_...`), aman dikirim ke browser |
| `DATABASE_URL` | produksi | Connection string Postgres dari **Connect > Transaction pooler** (port `6543`). Kosong = SQLite lokal |
| `GEMINI_API_KEY` | tidak | Fallback kunci Gemini. Normalnya diisi per pengguna lewat **Pengaturan > API Key Gemini** |
| `CREDENTIALS_KEY` | produksi | Kunci AES-256-GCM (hex 64 karakter) untuk enkripsi Application Password WordPress dan kredensial Search Console |
| `CRON_SECRET` | ya | Rahasia endpoint `/api/cron/process-scheduled` |
| `INDEXNOW_KEY` | tidak | Fallback kunci IndexNow global. Normalnya diisi per website lewat UI |
| `INDEXNOW_ENDPOINT` | tidak | Override endpoint IndexNow, default `https://api.indexnow.org/indexnow` |
| `INDEXNOW_KEY_LOCATION` | tidak | Override URL file kunci bila tidak di root domain |
| `GSC_SERVICE_ACCOUNT_JSON` | tidak | Fallback JSON service account Search Console (per user lewat UI) |
| `GSC_SERVICE_ACCOUNT_EMAIL` | tidak | Fallback `client_email` service account |
| `GSC_PRIVATE_KEY` | tidak | Fallback `private_key` service account |
| `GSC_SITEMAP_URL` | tidak | Fallback URL sitemap, default `https://<host>/sitemap_index.xml` |
| `GSC_SITE_URL` | tidak | Fallback property Search Console, default `https://<host>/` |
| `SIMILARITY_THRESHOLD` | tidak | Ambang kemiripan judul/konten `0`-`1`, default `0.6` |
| `SIMILARITY_COMPARE_LIMIT` | tidak | Jumlah artikel pembanding per pemeriksaan, default `200` |
| `DEFAULT_DAILY_GENERATE_LIMIT` | tidak | Kuota generate harian untuk user baru, default `10` |
| `DEFAULT_POSTS_PER_DAY` | tidak | Batas artikel per hari per website, default `3` |
| `BULK_MAX_KEYWORDS` | tidak | Maksimal keyword per request bulk, default `10` |
| `RATE_GENERATE_PER_MIN` | tidak | Rate limit generate per menit per user, default `6` |
| `RATE_BULK_PER_MIN` | tidak | Rate limit bulk per menit per user, default `2` |
| `RATE_WRITE_PER_MIN` | tidak | Rate limit tulis (settings) per menit per user, default `30` |
| `HOST` | tidak | Default `0.0.0.0` |
| `PORT` | tidak | Default `3000` |

## Endpoint

Semua endpoint di bawah `/api` dan selain `/api/health`, `/api/realtime/config`, `/api/auth/me`, dan `/api/cron/process-scheduled` memerlukan header `Authorization: Bearer <token>`.

- `GET /api/health` — status server dan mode database
- `GET /api/realtime/config` — URL dan anon key untuk klien Supabase
- `GET /api/auth/me` — profil pengguna dari token
- `GET|POST /api/websites`, `POST /api/websites/:id/test`, `DELETE /api/websites/:id`
- `PUT /api/websites/:id/index-config` — setel kunci IndexNow dan property GSC per website
- `POST /api/websites/:id/test-indexnow`, `POST /api/websites/:id/test-gsc`
- `GET|PUT|DELETE /api/settings/gsc` — kredensial service account Search Console (tidak pernah dikirim balik)
- `GET|PUT|DELETE /api/settings/gemini` — API key Gemini per akun (terenkripsi, hanya hint yang dikirim balik)
- `POST /api/settings/gemini/test` — uji API key tersimpan tanpa memakai kuota generate
- `GET|PUT /api/settings` — preferensi konten, batas artikel per hari, dan kuota generate
- `POST /api/articles/generate`, `POST /api/articles/generate-bulk`
- `GET /api/articles?limit=&offset=`, `GET|PUT|DELETE /api/articles/:id`, `POST /api/articles/:id/draft`, `POST /api/articles/:id/sync-yoast`
- `POST /api/articles/:id/resubmit-index` — kirim ulang URL artikel ke kanal index
- `GET /api/index/status`, `GET /api/index/submissions`, `POST /api/index/check`
- `GET /api/jobs?limit=&offset=`, `GET /api/dashboard`
- `POST /api/cron/process-scheduled` — dipanggil penjadwal eksternal dengan `Authorization: Bearer <CRON_SECRET>`

## Auto indexing

Setiap artikel yang berhasil dipublikasikan (lewat `POST /api/articles/:id/draft`
dengan `publish: true`, atau jadwal cron) otomatis masuk antrean `index_submissions`
dan dikirim ke kanal index yang tersedia.

**1. Deteksi kemiripan.** Sebelum publikasi, isi artikel di-shingle 5 kata dan
dibandingkan Jaccard dengan artikel lain milik website + pengguna yang sama.
Bila kemiripan ≥ `SIMILARITY_THRESHOLD`, publikasi ditolak `409` dengan judul
artikel pembanding dan persentasenya. Sidik jari (`content_fp`) disimpan saat
publikasi, dan `POST /api/cron/process-scheduled` melakukan backfill untuk artikel lama.

**2. IndexNow.** Protokol ini dipakai Bing, Yandex, dan Seznam (bukan Google).
Kunci dibuat di UI (**Kanal Index** pada tabel website → **Generate**) atau manual,
lalu file `<kunci>.txt` berisi kunci itu harus bisa diakses di root domain WordPress.
Verifikasi:

```powershell
curl.exe -s https://domain-anda.com/<kunci>.txt
```

Bila file belum ada, `POST /api/websites/:id/test-indexnow` mengembalikan `404`
beserta nama file dan lokasi unggah yang diharapkan. Setelah file terpasang,
submit hanya mengirim URL dari satu host dan menerima `200`/`202` sebagai sukses.

**3. Google Search Console.** Isi service account di tab **Pengaturan**:
JSON utuh, atau pasangan `client_email` + `private_key`. Service account itu harus
ditambahkan sebagai user (minimal **Full**) pada property Search Console.
Aplikasi lalu memakai URL Inspection API untuk memantau status index dan
men-submit sitemap. Batas yang perlu diketahui:

- **Indexing API Google hanya untuk `JobPosting` dan `BroadcastEvent`.** Tidak ada
  API resmi untuk memaksa index artikel biasa; kedatangan crawler tetap ditentukan Google.
- **Sitemap ping Google sudah dihentikan sejak 2023.** Yang dipakai adalah
  `PUT /webmasters/v3/sites/<site>/sitemaps/<sitemap>` untuk mendaftarkan ulang sitemap.
- **IndexNow tidak didukung Google**, jadi Google hanya tahu dari sitemap dan tautan internal.

**4. Antrean dan pemantauan.** Cron memanggil `processDue(2)` untuk memproses
antrean yang jatuh tempo, lalu menjadwalkan pemeriksaan ulang harian. Status:
`pending` → `submitted` → `indexed` / `not_indexed` / `unavailable`. Bila kanal GSC
belum dikonfigurasi, status langsung `unavailable` dengan `next_check_at = NULL`
supaya antrean tidak pernah macet. Artikel yang masih `Crawled - currently not indexed`
setelah dua percobaan ditandai `needs_refresh = 1` dan muncul di dasbor.

**Keamanan kredensial.** `gsc_service_account_json`, `gsc_private_key`, dan
`gemini_api_key` disimpan terenkripsi AES-256-GCM (`v1:<iv>:<tag>:<cipher>`) memakai
`CREDENTIALS_KEY` (fallback `SESSION_SECRET`). Endpoint `GET /api/settings/gsc` dan
`GET /api/settings/gemini` hanya mengembalikan status, nilai tersamar, dan asal
nilai — tidak pernah nilai mentahnya.

## Kuota dan rate limit

Pendaftaran terbuka, jadi pemakaian dibatasi berlapis. Setiap pengguna memakai
API key Gemini-nya sendiri lewat **Pengaturan > API Key Gemini**; bila akun belum
mengisi key, server memakai fallback `GEMINI_API_KEY` dari env.

- **Kuota harian** per akun (`user_settings.daily_generate_limit`, default 10). Setiap generate dicatat di `usage_events`; bila habis, endpoint mengembalikan `429`.
- **Rate limit** in-memory per instance untuk generate, bulk, dan penulisan settings.
- **Batas bulk** `BULK_MAX_KEYWORDS` keyword per request, dan jumlah keyword tidak boleh melebihi sisa kuota hari itu.
- **Batas jadwal** `posts_per_day` per website, diatur user di halaman Pengaturan.

## Deploy ke Vercel

1. Import repo, framework preset: **Other**.
2. Tambahkan environment variables di atas.
3. Isi `DATABASE_URL` dengan connection string Supabase (pakai port `6543` untuk pooler).
4. Atur jadwal pemanggilan `/api/cron/process-scheduled` (misalnya Vercel Cron tiap 5 menit) dengan header `Authorization: Bearer $CRON_SECRET`.

## Catatan keamanan

- Jangan commit `.env`, `data/`, atau `node_modules/`.
- `app_password` WordPress disimpan terenkripsi AES-256-GCM (`enc:v1:...`) bila `CREDENTIALS_KEY` diset. Tanpa kunci itu, nilai disimpan apa adanya dan hanya cocok untuk mode lokal.
- RLS aktif di semua tabel; role `anon` tidak punya akses, `authenticated` dibatasi `owner_id = auth.uid()`.
- Gunakan Application Password WordPress, bukan password login utama.
- Rotasi `GEMINI_API_KEY`, `DATABASE_URL`, `CREDENTIALS_KEY`, dan `CRON_SECRET` bila pernah terekspos. Mengganti `CREDENTIALS_KEY` membuat password WordPress lama dan kredensial Search Console tidak bisa didekripsi, jadi isi ulang keduanya setelahnya. Aplikasi akan melaporkan `Kredensial tersimpan tidak bisa dibuka` pada `GET /api/settings/gsc`; hapus lalu simpan ulang kredensialnya.
- Kunci IndexNow bukan rahasia (memang harus bisa dibaca publik di `<kunci>.txt`), tetapi tetap tidak dikirim balik lewat `GET /api/websites` — hanya flag `has_indexnow_key`.
