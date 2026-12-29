const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function showView(loggedIn) {
  $('#login-view').classList.toggle('hidden', loggedIn);
  $('#app-view').classList.toggle('hidden', !loggedIn);
}

function badge(status) {
  const map = { draft_wp: ['ok', 'Draf'], published: ['ok', 'Terpublish'], failed: ['bad', 'Gagal'], generated: ['pending', 'Menunggu'] };
  const [cls, label] = map[status] || ['neutral', status];
  return `<span class="badge ${cls}">${label}</span>`;
}

function scoreBadge(v) {
  const cls = v >= 80 ? 'ok' : v >= 60 ? 'warn' : 'bad';
  return `<span class="badge ${cls}">${v ?? '-'}</span>`;
}

function resultActions(articleId, wpLink) {
  return `<div class="row-actions">
    <button class="btn small" data-view-article="${articleId}">Lihat artikel</button>
    ${wpLink ? `<a class="btn small" href="${esc(wpLink)}" target="_blank" rel="noopener">Buka WordPress</a>
    <button class="btn small" data-check-index="${articleId}">Cek index</button>
    <button class="btn small" data-resubmit-index="${articleId}">Kirim ulang</button>` : ''}
    <button class="btn small danger" data-delete-article="${articleId}">Hapus</button>
  </div>`;
}

function formatSchedule(value) {
  return value
    ? `${new Date(value).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' })} WIB`
    : '-';
}

function tableSkeleton(columns, rows = 5) {
  return Array.from({ length: rows }, () => `
    <tr class="skeleton-row">
      ${Array.from({ length: columns }, () => '<td><span class="skeleton-line"></span></td>').join('')}
    </tr>`).join('');
}

function kpiSkeleton() {
  ['stat-websites', 'stat-articles', 'stat-scheduled'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '<span class="skeleton-number"></span>';
  });
}

// ---------- Auth (Supabase) ----------
const SUPABASE_STORAGE_KEY = 'artikelin-supabase-session';

let supabaseClient = null;
let session = null;

async function getSupabase() {
  if (supabaseClient) return supabaseClient;
  const config = await fetch('/api/realtime/config').then(r => r.json());
  if (!config.url || !config.anonKey) throw new Error('Supabase belum dikonfigurasi di server');
  supabaseClient = window.supabase.createClient(config.url, config.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: SUPABASE_STORAGE_KEY },
    realtime: { params: { eventsPerSecond: 5 } },
  });
  session = (await supabaseClient.auth.getSession()).data.session;
  supabaseClient.auth.onAuthStateChange((_event, next) => { session = next; });
  return supabaseClient;
}

async function accessToken() {
  if (!session) return null;
  const now = Math.floor(Date.now() / 1000);
  if (session.expires_at && session.expires_at - now < 60) {
    const { data } = await supabaseClient.auth.refreshSession();
    session = data.session;
  }
  return session?.access_token || null;
}

async function api(path, options = {}) {
  const token = await accessToken();
  const res = await fetch('/api' + path, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    // Token ditolak server: buang sesi lokal supaya pengguna kembali ke form masuk.
    if (path !== '/auth/me') await signOut();
    throw Object.assign(new Error(data.error || 'Sesi berakhir, silakan masuk lagi'), { status: 401 });
  }
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status });
  return data;
}

async function signOut() {
  session = null;
  try { await supabaseClient?.auth.signOut(); } catch {}
  showView(false);
}

// ---------- Login Google (Supabase OAuth) ----------
function googleRedirectTo() {
  // Kembali ke origin yang sama tanpa hash/query OAuth lama.
  return `${window.location.origin}${window.location.pathname}`;
}

async function signInWithGoogle() {
  const btn = $('#auth-google');
  $('#auth-error').textContent = '';
  btn.disabled = true;
  try {
    const client = await getSupabase();
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: googleRedirectTo(),
        queryParams: { prompt: 'select_account' },
      },
    });
    if (error) throw error;
  } catch (err) {
    $('#auth-error').textContent = /provider is not enabled/i.test(err.message || '')
      ? 'Login Google belum diaktifkan. Aktifkan provider Google di dashboard Supabase (Authentication → Providers).'
      : err.message;
    btn.disabled = false;
  }
}

$('#auth-google').addEventListener('click', signInWithGoogle);

let authMode = 'login';

function setAuthMode(mode) {
  authMode = mode;
  document.querySelectorAll('[data-auth-tab]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.authTab === mode);
  });
  $('#auth-confirm-wrap').classList.toggle('hidden', mode !== 'register');
  $('#auth-submit').textContent = mode === 'register' ? 'Daftar' : 'Masuk';
  $('#auth-password').setAttribute('autocomplete', mode === 'register' ? 'new-password' : 'current-password');
  $('#auth-error').textContent = '';
}

document.querySelectorAll('[data-auth-tab]').forEach(btn => {
  btn.addEventListener('click', () => setAuthMode(btn.dataset.authTab));
});

$('#auth-forgot').addEventListener('click', async () => {
  const email = $('#auth-email').value.trim();
  $('#auth-error').textContent = '';
  if (!email) {
    $('#auth-error').textContent = 'Isi email dulu untuk mengirim tautan reset.';
    return;
  }
  try {
    const client = await getSupabase();
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password.html`,
    });
    if (error) throw error;
    toast('Tautan reset password sudah dikirim ke email Anda.');
  } catch (err) {
    $('#auth-error').textContent = err.message;
  }
});

$('#auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#auth-error').textContent = '';
  const email = $('#auth-email').value.trim();
  const password = $('#auth-password').value;
  const submit = $('#auth-submit');
  submit.disabled = true;
  try {
    const client = await getSupabase();
    if (authMode === 'register') {
      if (password !== $('#auth-confirm').value) throw new Error('Konfirmasi password tidak sama');
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: window.location.origin },
      });
      if (error) throw error;
      if (!data.session) {
        setAuthMode('login');
        $('#auth-error').textContent = 'Pendaftaran berhasil. Cek email untuk konfirmasi, lalu masuk.';
        return;
      }
      session = data.session;
    } else {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      session = data.session;
    }
    await enterApp();
  } catch (err) {
    $('#auth-error').textContent = err.message === 'Invalid login credentials'
      ? 'Email atau password salah.'
      : err.message;
  } finally {
    submit.disabled = false;
  }
});

$('#logout-btn').addEventListener('click', async () => {
  await signOut();
  showView(false);
});

$('#drawer-backdrop').addEventListener('click', closeArticleDrawer);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#dashboard-article-preview').classList.contains('hidden')) {
    closeArticleDrawer();
  }
});

document.addEventListener('click', async (e) => {
  const deleteId = e.target.dataset?.deleteArticle;
  if (deleteId) {
    if (!confirm('Hapus artikel ini dari sistem? Artikel di WordPress tidak ikut terhapus.')) return;
    e.target.disabled = true;
    try {
      await api(`/articles/${deleteId}`, { method: 'DELETE' });
      toast('Artikel dihapus');
      loaders.articles().catch(() => {});
      loaders.dashboard().catch(() => {});
    } catch (err) {
      toast(err.message);
      e.target.disabled = false;
    }
    return;
  }
  const articleId = e.target.dataset?.viewArticle;
  if (!articleId) return;
  try {
    const article = await api(`/articles/${articleId}`);
    const box = $('#dashboard-article-preview');
    const backdrop = $('#drawer-backdrop');
    box.classList.remove('hidden');
    backdrop.classList.remove('hidden');
    box.innerHTML = `
      <div class="drawer-head">
        <div>
          <p class="eyebrow">Pratinjau artikel</p>
          <h2>${esc(article.title)}</h2>
        </div>
        <button type="button" class="btn drawer-close" data-close-drawer aria-label="Tutup pratinjau">Tutup</button>
      </div>
      <p class="muted">Keyword: ${esc(article.keyword)} · SEO ${scoreBadge(article.seo_score)} · GEO ${scoreBadge(article.geo_score)} · ${badge(article.status)}</p>
      <p><strong>Meta title:</strong> ${esc(article.meta_title)} (${(article.meta_title || '').length}/60)<br>
      <strong>Meta description:</strong> ${esc(article.meta_description)} (${(article.meta_description || '').length}/155)<br>
      <strong>Slug:</strong> ${esc(article.slug)}</p>
      <div class="preview-body">${article.content_html}</div>
      ${article.wp_link ? `<p class="drawer-wordpress-link"><a class="btn primary" href="${esc(article.wp_link)}" target="_blank" rel="noopener">Buka artikel di WordPress</a></p>` : ''}`;
    box.querySelector('[data-close-drawer]').addEventListener('click', closeArticleDrawer);
    document.body.style.overflow = 'hidden';
  } catch (err) {
    toast(err.message);
  }
});

function closeArticleDrawer() {
  $('#dashboard-article-preview').classList.add('hidden');
  $('#drawer-backdrop').classList.add('hidden');
  document.body.style.overflow = '';
}

// ---------- Tabs ----------
document.querySelectorAll('.tab').forEach(btn => btn.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b === btn));
  document.querySelectorAll('main .panel').forEach(p => p.classList.add('hidden'));
  const tab = btn.dataset.tab;
  const labels = { dashboard: 'Dashboard', websites: 'Website', generate: 'Generate Artikel', articles: 'Artikel', settings: 'Pengaturan' };
  $('#topbar-section').textContent = labels[tab] || 'Dashboard';
  $('#tab-' + tab).classList.remove('hidden');
  loaders[tab]?.();
}));

// ---------- Theme ----------
function applyTheme(theme) {
  const isDark = theme === 'dark';
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  document.querySelectorAll('.theme-toggle').forEach(button => {
    button.setAttribute('aria-label', isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap');
    button.setAttribute('aria-pressed', String(isDark));
  });
}

applyTheme(localStorage.getItem('theme') || 'light');

document.querySelectorAll('.theme-toggle').forEach(button => {
  button.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('theme', next);
    applyTheme(next);
  });
});

// ---------- Sidebar ----------
const appView = $('#app-view');
const sidebarToggle = $('#sidebar-toggle');
const sidebarExpand = $('#sidebar-expand');

function applySidebar(collapsed) {
  appView.classList.toggle('sidebar-collapsed', collapsed);
  const label = collapsed ? 'Tampilkan sidebar' : 'Sembunyikan sidebar';
  [sidebarToggle, sidebarExpand].forEach(button => {
    button.setAttribute('aria-expanded', String(!collapsed));
    button.setAttribute('aria-label', label);
    button.title = label;
  });
}

applySidebar(localStorage.getItem('sidebarCollapsed') === 'true');

function toggleSidebar() {
  const collapsed = !appView.classList.contains('sidebar-collapsed');
  localStorage.setItem('sidebarCollapsed', String(collapsed));
  applySidebar(collapsed);
}

sidebarToggle.addEventListener('click', toggleSidebar);
sidebarExpand.addEventListener('click', toggleSidebar);

const loaders = {
  dashboard: async () => {
    kpiSkeleton();
    $('#job-rows').innerHTML = tableSkeleton(6, 5);
    try {
      await api('/cron/process-scheduled', { method: 'POST', body: {} });
    } catch (err) {
      if (err.status !== 401) console.warn(err.message);
    }
    const d = await api('/dashboard');
    $('#stat-websites').textContent = d.websites;
    $('#stat-articles').textContent = d.published;
    $('#stat-scheduled').textContent = d.scheduled;
    if (d.quota) {
      $('#stat-quota').textContent = `${d.quota.used}/${d.quota.limit}`;
      $('#stat-quota').title = d.quota.allowed
        ? `Sisa ${d.quota.remaining} generate hari ini`
        : 'Kuota generate hari ini habis';
    }
    const jobs = await api('/jobs');
    if (d.index) {
      $('#stat-indexed').textContent = d.index.indexed;
      $('#stat-not-indexed').textContent = d.index.notIndexed;
      $('#stat-index-pending').textContent = d.index.pending;
      $('#stat-needs-refresh').textContent = d.index.needsRefresh;
      const channels = [];
      channels.push(d.index.configured.gsc ? 'GSC' : 'GSC belum');
      channels.push(`IndexNow ${d.index.configured.indexnowSites} situs`);
      $('#stat-channels').textContent = d.index.configured.indexnow ? 'IndexNow' : 'IndexNow belum';
      $('#stat-channels').title = channels.join(' · ');
    }
    loadIndexRows().catch(() => {});
    const statusLabel = {
      queued: ['pending', 'Menunggu'],
      processing: ['warn', 'Diproses'],
      published: ['ok', 'Terpublish'],
      failed: ['bad', 'Gagal'],
    };
    window.__currentJobs = jobs;
    const activeFilter = document.querySelector('.filter-btn.active')?.dataset.jobFilter || 'all';
    const visibleJobs = activeFilter === 'all'
      ? jobs
      : jobs.filter(j => (statusLabel[j.status]?.[1] || j.status) === activeFilter);
    $('#job-rows').innerHTML = visibleJobs.map(j => {
      const [cls, label] = statusLabel[j.status] || ['neutral', j.status];
      const previewId = j.generated_article_id || j.published_article_id;
      const result = previewId
        ? resultActions(previewId, j.article_wp_link)
        : esc(j.error || '-');
      return `<tr>
        <td>${previewId || '-'}</td>
        <td>${esc(j.keyword)}</td>
        <td>${esc(j.website_name || '-')}</td>
        <td>${esc(formatSchedule(j.scheduled_at))}</td>
        <td><span class="badge ${cls}">${label}</span></td>
        <td>${result}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="6" class="empty-row">Tidak ada keyword pada filter ini</td></tr>';
  },
  websites: loadWebsites,
  generate: loadWebsiteOptions,
  articles: loadArticles,
  settings: loadSettings,
};

document.querySelectorAll('.filter-btn').forEach(button => {
  button.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach(btn => btn.classList.remove('active'));
    button.classList.add('active');
    loaders.dashboard().catch(() => {});
  });
});

$('#refresh-index-rows')?.addEventListener('click', () => {
  loadIndexRows().catch(err => toast(err.message));
});

// ---------- Websites ----------
async function loadWebsites() {
  $('#website-rows').innerHTML = tableSkeleton(6, 4);
  const rows = await api('/websites');
  window.__websites = rows;
  $('#website-rows').innerHTML = rows.map(w => `
    <tr>
      <td>${esc(w.name)}</td><td>${esc(w.url)}</td><td>${esc(w.username)}</td>
      <td>${w.last_status === 'connected' ? '<span class="badge ok">Connected</span>' : w.last_status === 'failed' ? '<span class="badge bad">Failed</span>' : '<span class="badge neutral">Belum dites</span>'}</td>
      <td>${Number(w.has_indexnow_key) ? '<span class="badge ok">IndexNow</span>' : '<span class="badge neutral">IndexNow belum</span>'}${w.gsc_site_url ? ' <span class="badge ok">GSC</span>' : ''}</td>
      <td>
        <div class="row-actions">
          <button class="btn small" data-test="${w.id}">Test WP</button>
          <button class="btn small" data-test-indexnow="${w.id}">Test IndexNow</button>
          <button class="btn small" data-test-gsc="${w.id}">Test GSC</button>
          <button class="btn small" data-channel="${w.id}">Kanal</button>
          <button class="btn small danger" data-del="${w.id}">Hapus</button>
        </div>
      </td>
    </tr>`).join('') || '<tr><td colspan="6" class="empty-row">Belum ada website</td></tr>';
  const options = rows.map(w => `<option value="${w.id}">${esc(w.name)}</option>`).join('');
  const select = $('#index-config-website');
  if (select) {
    const previous = select.value;
    select.innerHTML = options || '<option value="">(belum ada website)</option>';
    if (previous && rows.some(w => String(w.id) === previous)) select.value = previous;
    fillIndexConfigForm();
  }
}

function fillIndexConfigForm() {
  const select = $('#index-config-website');
  if (!select) return;
  const site = (window.__websites || []).find(w => String(w.id) === select.value);
  const form = $('#index-config-form');
  if (!form) return;
  form.elements.indexnow_key.value = '';
  form.elements.gsc_site_url.value = site?.gsc_site_url || '';
  form.elements.gsc_sitemap_url.value = site?.gsc_sitemap_url || '';
  $('#index-config-msg').textContent = site
    ? `${site.name}: ${Number(site.has_indexnow_key) ? 'kunci IndexNow tersimpan' : 'belum ada kunci IndexNow'}.`
    : '';
}

$('#index-config-website')?.addEventListener('change', fillIndexConfigForm);

function bindKeyGenerator(buttonId, inputName) {
  const button = document.getElementById(buttonId);
  if (!button) return;
  button.addEventListener('click', () => {
    const form = button.closest('form');
    form.elements[inputName].value = randomIndexNowKey();
    if (form.elements[inputName]) form.elements[inputName].focus();
  });
}

bindKeyGenerator('generate-indexnow-key', 'indexnow_key');
bindKeyGenerator('generate-indexnow-key-2', 'indexnow_key');

$('#index-config-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  const msg = $('#index-config-msg');
  if (!f.website_id) {
    msg.textContent = 'Tambahkan website dulu.';
    return;
  }
  msg.textContent = 'Menyimpan konfigurasi kanal index...';
  try {
    const r = await api(`/websites/${f.website_id}/index-config`, {
      method: 'PUT',
      body: {
        indexnow_key: f.indexnow_key,
        gsc_site_url: f.gsc_site_url,
        gsc_sitemap_url: f.gsc_sitemap_url,
      },
    });
    msg.textContent = r.key_file_url
      ? `Kanal index tersimpan. Unggah berkas berisi kunci ke ${r.key_file_url}, lalu jalankan Test IndexNow.`
      : 'Kanal index tersimpan tanpa kunci IndexNow.';
    toast('Konfigurasi kanal index tersimpan');
    await loadWebsites();
  } catch (err) {
    msg.textContent = err.message;
  }
});

$('#website-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  try {
    await api('/websites', { method: 'POST', body: f });
    e.target.reset();
    $('#website-msg').textContent = 'Website disimpan. Jalankan Test untuk memverifikasi.';
    loadWebsites();
  } catch (err) {
    $('#website-msg').textContent = err.message;
  }
});

$('#website-rows').addEventListener('click', async (e) => {
  const test = e.target.dataset.test;
  const testIndexNow = e.target.dataset.testIndexnow;
  const testGsc = e.target.dataset.testGsc;
  const channel = e.target.dataset.channel;
  const del = e.target.dataset.del;
  if (test) {
    e.target.disabled = true;
    try {
      const r = await api(`/websites/${test}/test`, { method: 'POST' });
      toast(r.ok ? `Terhubung sebagai ${r.user}` : r.message);
    } catch (err) {
      toast(err.message);
    }
    loadWebsites();
  }
  if (testIndexNow) {
    e.target.disabled = true;
    try {
      const r = await api(`/websites/${testIndexNow}/test-indexnow`, { method: 'POST' });
      toast(r.message || (r.ok ? 'Berkas kunci IndexNow terverifikasi' : 'Berkas kunci IndexNow belum siap'));
    } catch (err) {
      toast(err.message);
    }
    e.target.disabled = false;
  }
  if (testGsc) {
    e.target.disabled = true;
    try {
      const r = await api(`/websites/${testGsc}/test-gsc`, { method: 'POST' });
      toast(r.ok
        ? `Akses GSC OK (${r.permissionLevel || 'permission tidak dilaporkan'})`
        : r.message || 'Akses GSC belum siap');
    } catch (err) {
      toast(err.message);
    }
    e.target.disabled = false;
  }
  if (channel) {
    const select = $('#index-config-website');
    select.value = channel;
    fillIndexConfigForm();
    $('#index-config-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('#index-config-form').elements.indexnow_key.focus();
  }
  if (del && confirm('Hapus website ini?')) {
    await api(`/websites/${del}`, { method: 'DELETE' });
    loadWebsites();
  }
});

async function loadWebsiteOptions() {
  const rows = await api('/websites');
  $('#generate-website').innerHTML = rows.map(w => `<option value="${w.id}">${esc(w.name)}</option>`).join('')
    || '<option value="">(belum ada website)</option>';
}

// ---------- Generate ----------
$('#generate-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button[type=submit]');
  const f = Object.fromEntries(new FormData(e.target));
  btn.disabled = true;
  $('#generate-msg').textContent = 'Menjadwalkan keyword...';
  try {
    const nowWib = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const r = await api('/articles/generate-bulk', {
      method: 'POST',
      body: {
        keywords: f.keywords,
        contact_name: f.contact_name,
        contact_phone: f.contact_phone,
        audience: f.audience,
        location: f.location,
        website_id: Number(f.website_id) || null,
        mode: f.mode,
        date: nowWib,
      },
    });
    const jobs = r.jobs || [];
    const failed = jobs.filter(j => j.status === 'failed').length;
    $('#generate-msg').textContent = failed
      ? `${jobs.length - failed} keyword masuk antrian, ${failed} gagal digenerate.`
      : `${jobs.length} keyword masuk antrian posting.`;
    await loaders.dashboard();
    loadArticles();
  } catch (err) {
    $('#generate-msg').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

// ---------- Settings ----------
async function loadSettings() {
  const s = await api('/settings');
  const form = $('#settings-form');
  ['audience', 'location', 'contact_name', 'contact_phone', 'posts_per_day', 'daily_generate_limit']
    .forEach(key => {
      const field = form.elements[key];
      if (field) field.value = s[key] ?? '';
    });
  $('#settings-msg').textContent = '';
  await Promise.all([loadGeminiSettings(), loadGscSettings()]);
}

$('#settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button[type=submit]');
  const f = Object.fromEntries(new FormData(e.target));
  btn.disabled = true;
  $('#settings-msg').textContent = 'Menyimpan...';
  try {
    await api('/settings', {
      method: 'PUT',
      body: {
        audience: f.audience,
        location: f.location,
        contact_name: f.contact_name,
        contact_phone: f.contact_phone,
        posts_per_day: Number(f.posts_per_day),
        daily_generate_limit: Number(f.daily_generate_limit),
      },
    });
    $('#settings-msg').textContent = 'Pengaturan tersimpan.';
    toast('Pengaturan tersimpan');
  } catch (err) {
    $('#settings-msg').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

function renderPreview(a) {
  const report = a.seo_report || {};
  const checks = (report.checks || []).map(c => `<li class="${c.pass ? 'pass' : 'fail'}">${c.pass ? '✔' : '✖'} ${esc(c.name)}</li>`).join('');
  const box = $('#article-preview');
  box.classList.remove('hidden');
  box.innerHTML = `
    <h2>${esc(a.title)}</h2>
    <p class="muted">Keyword: ${esc(a.keyword)} · SEO ${scoreBadge(a.seo_score)} · GEO ${scoreBadge(a.geo_score)} · ${badge(a.status)}</p>
    <p><strong>Meta title:</strong> ${esc(a.meta_title)} (${(a.meta_title || '').length}/60)<br>
       <strong>Meta description:</strong> ${esc(a.meta_description)} (${(a.meta_description || '').length}/155)<br>
       <strong>Slug:</strong> ${esc(a.slug)}</p>
    <details><summary>Cek SEO/GEO</summary><ul class="checks">${checks}</ul></details>
    <div class="preview-body">${a.content_html}</div>`;
}

// ---------- Articles ----------
async function loadArticles() {
  $('#article-rows').innerHTML = tableSkeleton(9, 5);
  const rows = await api('/articles');
  window.__articles = rows;
  $('#article-rows').innerHTML = rows.map(a => `
    <tr>
      <td>${a.id}</td><td>${esc(a.keyword)}</td>
      <td>${esc(a.website_name || '-')}</td><td>${esc(formatSchedule(a.scheduled_at))}</td>
      <td>${scoreBadge(a.seo_score)}</td><td>${scoreBadge(a.geo_score)}</td>
      <td>${badge(a.status)}</td>
      <td>${indexBadge(a.index_status, a.needs_refresh)}</td>
      <td>${resultActions(a.id, a.wp_link)}</td>
    </tr>`).join('') || '<tr><td colspan="9" class="empty-row">Belum ada artikel</td></tr>';
}

document.addEventListener('click', async (e) => {
  const checkId = e.target.dataset?.checkIndex;
  const resubmitId = e.target.dataset?.resubmitIndex;
  if (!checkId && !resubmitId) return;
  const row = (window.__articles || []).find(a => String(a.id) === String(checkId || resubmitId));
  e.target.disabled = true;
  try {
    if (resubmitId) {
      const r = await api(`/articles/${resubmitId}/resubmit-index`, { method: 'POST' });
      toast(r.ok ? `URL dikirim ulang. ${r.message}` : `Kirim ulang selesai tanpa kanal aktif. ${r.message}`);
    } else {
      if (!row?.wp_link) throw new Error('Artikel ini belum punya URL publik');
      const r = await api('/index/check', { method: 'POST', body: { url: row.wp_link } });
      toast(r.message || (r.ok ? 'Pemeriksaan index selesai' : 'Pemeriksaan index dilewati'));
    }
    await loadArticles();
    loadIndexRows().catch(() => {});
  } catch (err) {
    toast(err.message);
  } finally {
    e.target.disabled = false;
  }
});

// ---------- Google Search Console creds ----------
async function loadGeminiSettings() {
  const box = $('#gemini-status');
  if (!box) return;
  try {
    const s = await api('/settings/gemini');
    box.textContent = s.configured ? `Siap dipakai${s.key_hint ? ` (${s.key_hint})` : ''}` : 'Belum ada API key';
    box.className = `badge ${s.configured ? (s.sources?.api_key === 'env' ? 'warn' : 'ok') : 'warn'}`;
    $('#gemini-encryption').textContent = s.configured
      ? `Enkripsi: ${s.encryption} · model ${s.model}${s.sources?.api_key === 'env' ? ' · dari .env' : ''}`
      : 'Tanpa API key, generate artikel akan gagal.';
    const form = $('#gemini-form');
    if (form && !form.elements.gemini_model.value) form.elements.gemini_model.value = s.model || '';
    $('#gemini-msg').textContent = s.error || '';
  } catch (err) {
    box.textContent = 'Gagal memuat status';
    box.className = 'badge bad';
    $('#gemini-msg').textContent = err.message;
  }
}

$('#gemini-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  if (!String(f.gemini_api_key || '').trim() && !String(f.gemini_model || '').trim()) {
    $('#gemini-msg').textContent = 'Isi API key terlebih dahulu.';
    return;
  }
  const btn = $('#gemini-save');
  btn.disabled = true;
  $('#gemini-msg').textContent = 'Menyimpan API key...';
  try {
    const r = await api('/settings/gemini', {
      method: 'PUT',
      body: { api_key: f.gemini_api_key, model: f.gemini_model },
    });
    const keySent = Boolean(String(f.gemini_api_key || '').trim());
    e.target.elements.gemini_api_key.value = '';
    await loadGeminiSettings();
    if (keySent) {
      $('#gemini-msg').textContent = `API key tersimpan (enkripsi: ${r.encryption}). Jalankan Test untuk memverifikasi.`;
    } else {
      $('#gemini-msg').textContent = `Model diubah ke ${r.model}. API key tidak diubah.`;
    }
  } catch (err) {
    $('#gemini-msg').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

$('#gemini-test').addEventListener('click', async () => {
  $('#gemini-msg').textContent = 'Menguji API key Gemini...';
  try {
    const r = await api('/settings/gemini/test', { method: 'POST' });
    $('#gemini-msg').textContent = r.message || (r.ok ? 'API key valid.' : 'API key belum bisa dipakai.');
  } catch (err) {
    $('#gemini-msg').textContent = err.message;
  }
});

$('#gemini-clear').addEventListener('click', async () => {
  if (!confirm('Hapus API key Gemini? Generate artikel akan gagal sampai key diisi lagi.')) return;
  try {
    const r = await api('/settings/gemini', { method: 'DELETE' });
    $('#gemini-msg').textContent = r.configured
      ? `Key akun dihapus, masih memakai fallback ${r.sources?.api_key === 'env' ? '.env' : 'server'}.`
      : 'API key Gemini dihapus.';
    await loadGeminiSettings();
  } catch (err) {
    $('#gemini-msg').textContent = err.message;
  }
});

async function loadGscSettings() {
  const box = $('#gsc-status');
  if (!box) return;
  try {
    const s = await api('/settings/gsc');
    box.textContent = s.configured ? `Terkonfigurasi${s.email ? ` (${s.email})` : ''}` : 'Belum dikonfigurasi';
    box.className = `badge ${s.configured ? (s.usable ? 'ok' : 'warn') : 'neutral'}`;
    $('#gsc-encryption').textContent = s.configured
      ? `Enkripsi: ${s.encryption}`
      : 'Tanpa kredensial, pemeriksaan index dilewati.';
    if (!s.configured) $('#gsc-encryption').textContent = 'Tanpa kredensial, pemeriksaan index dan submit sitemap dilewati.';
    const form = $('#gsc-form');
    if (s.sitemap_url && !form.elements.gsc_sitemap_url.value) form.elements.gsc_sitemap_url.value = s.sitemap_url;
    if (s.error) {
      $('#gsc-msg').textContent = s.error;
    } else if (s.configured && !s.usable) {
      $('#gsc-msg').textContent = 'Kredensial tersimpan tidak valid. Hapus lalu simpan ulang.';
    } else {
      $('#gsc-msg').textContent = '';
    }
  } catch (err) {
    box.textContent = 'Gagal memuat status';
    box.className = 'badge bad';
    $('#gsc-msg').textContent = err.message;
  }
}

$('#gsc-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  const btn = $('#gsc-save');
  btn.disabled = true;
  $('#gsc-msg').textContent = 'Menyimpan kredensial...';
  try {
    const r = await api('/settings/gsc', {
      method: 'PUT',
      body: { json: f.gsc_json, email: f.gsc_email, private_key: f.gsc_key, sitemap_url: f.gsc_sitemap_url },
    });
    e.target.elements.gsc_json.value = '';
    e.target.elements.gsc_key.value = '';
    await loadGscSettings();
    $('#gsc-msg').textContent = r.configured
      ? `Kredensial tersimpan (enkripsi: ${r.encryption}). Jalankan Test untuk memverifikasi akses.`
      : 'Belum ada kredensial lengkap yang tersimpan.';
  } catch (err) {
    $('#gsc-msg').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

$('#gsc-test').addEventListener('click', async () => {
  $('#gsc-msg').textContent = 'Menguji akses Search Console...';
  try {
    const rows = await api('/websites');
    const site = rows[0];
    if (!site) throw new Error('Tambahkan website dulu untuk menguji property Search Console');
    const r = await api(`/websites/${site.id}/test-gsc`, { method: 'POST' });
    $('#gsc-msg').textContent = r.ok
      ? `Akses OK ke ${r.siteUrl} (${r.permissionLevel || 'permission tidak dilaporkan'}).`
      : r.message || 'Akses Search Console belum siap.';
  } catch (err) {
    $('#gsc-msg').textContent = err.message;
  }
});

$('#gsc-clear').addEventListener('click', async () => {
  if (!confirm('Hapus kredensial Search Console? Pemeriksaan index akan dilewati sampai kredensial diisi lagi.')) return;
  try {
    await api('/settings/gsc', { method: 'DELETE' });
    $('#gsc-msg').textContent = 'Kredensial Search Console dihapus.';
    await loadGscSettings();
  } catch (err) {
    $('#gsc-msg').textContent = err.message;
  }
});

function indexBadge(status, needsRefresh) {
  const map = {
    indexed: ['ok', 'Terindeks'],
    not_indexed: ['warn', 'Belum terindeks'],
    submitted: ['pending', 'Terkirim'],
    pending: ['neutral', 'Antre'],
    unavailable: ['neutral', 'Tanpa GSC'],
  };
  const [cls, label] = map[status] || ['neutral', 'Belum antre'];
  const refresh = Number(needsRefresh) ? ' <span class="badge bad">Perlu refresh</span>' : '';
  return `<span class="badge ${cls}">${label}</span>${refresh}`;
}

function randomIndexNowKey() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

async function loadIndexRows() {
  $('#index-rows').innerHTML = tableSkeleton(6, 3);
  const rows = await api('/index/submissions?limit=20');
  $('#index-rows').innerHTML = rows.map(r => `
    <tr>
      <td><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.url.replace(/^https?:\/\//, '').slice(0, 48))}</a></td>
      <td>${esc(r.website_name || '-')}</td>
      <td>${indexBadge(r.status)}</td>
      <td>${esc(r.coverage_state || '-')}</td>
      <td>${r.last_checked_at ? esc(formatSchedule(r.last_checked_at)) : '-'}</td>
      <td class="muted">${esc((r.message || '').slice(0, 120) || '-')}</td>
    </tr>`).join('') || '<tr><td colspan="6" class="empty-row">Belum ada URL di antrean index</td></tr>';
}

// ---------- Startup ----------
let realtimeChannel = null;
let realtimeRefreshTimer = null;

async function setupRealtime() {
  if (realtimeChannel) return;
  const client = await getSupabase();
  const refresh = () => {
    clearTimeout(realtimeRefreshTimer);
    realtimeRefreshTimer = setTimeout(() => {
      const dashboardTab = document.querySelector('.tab[data-tab="dashboard"]');
      if (dashboardTab?.classList.contains('active')) {
        loaders.dashboard().catch(() => {});
      }
    }, 250);
  };
  realtimeChannel = client.channel('artikelin-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'article_jobs' }, refresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'articles' }, refresh)
    .subscribe();
}

// ---------- Identitas akun di sidebar ----------
// Username diambil dari metadata Supabase (nama lengkap Google, atau bagian
// sebelum @ pada email), lalu dirapikan jadi satu kata unik.
function accountName() {
  const user = session?.user || {};
  const meta = user.user_metadata || {};
  const raw = meta.full_name || meta.name || meta.user_name || '';
  if (String(raw).trim()) return String(raw).trim();
  const email = String(user.email || '');
  return email ? email.split('@')[0] : '';
}

function initialsOf(name, email) {
  const clean = String(name || '').replace(/[^\p{L}\p{N}\s._-]/gu, ' ').trim();
  const words = clean.split(/[\s._-]+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  if (words.length === 1) return words[0][0].toUpperCase();
  const mail = String(email || '');
  return mail ? mail[0].toUpperCase() : '?';
}

function renderAccount() {
  const user = session?.user || {};
  const email = String(user.email || '');
  const name = accountName();
  const mark = $('#brand-mark');
  const label = $('#brand-name');
  const sub = $('#brand-sub');
  if (!mark && !label) return;
  if (mark) mark.textContent = initialsOf(name, email);
  if (label) {
    label.textContent = name || 'Akun';
    label.title = email || name || 'Akun';
  }
  if (sub) {
    sub.textContent = email;
    sub.title = email;
  }
}

async function enterApp() {
  showView(true);
  renderAccount();
  document.querySelector('.tab[data-tab="dashboard"]').click();
  setupRealtime().catch(() => {});
  if (!window.__schedulePolling) {
    window.__schedulePolling = setInterval(() => {
      if (!document.querySelector('.tab[data-tab="dashboard"]').classList.contains('active')) return;
      loaders.dashboard().catch(() => {});
    }, 60 * 1000);
  }
}

(async function init() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('reset') === 'ok') {
    toast('Password berhasil diubah. Silakan masuk dengan password baru.');
    history.replaceState(null, '', window.location.pathname);
  }
  // Supabase mengembalikan ?code= (PKCE) atau #access_token setelah redirect OAuth.
  const oauthRedirect = params.has('code') || params.has('error') || window.location.hash.includes('access_token');
  const oauthError = params.get('error_description') || params.get('error');
  if (oauthError) {
    showView(false);
    $('#auth-error').textContent = `Login Google gagal: ${decodeURIComponent(oauthError.replace(/\+/g, ' '))}`;
  }
  try {
    await getSupabase();
    if (oauthRedirect) {
      // detectSessionInUrl menukar kode/hash menjadi sesi; beri waktu satu tick.
      const { data } = await supabaseClient.auth.getSession();
      session = data.session || session;
      if (session) history.replaceState(null, '', window.location.pathname);
    }
    if (!session) {
      showView(false);
      return;
    }
    await api('/auth/me');
    $('#auth-email').value = session.user.email || '';
    await enterApp();
  } catch {
    showView(false);
  }
})();
