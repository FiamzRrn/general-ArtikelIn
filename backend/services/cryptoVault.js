const crypto = require('crypto');

// Enkripsi kredensial kanal index (JSON service account GSC) dengan AES-256-GCM.
// Format simpan: v1:<iv_b64>:<tag_b64>:<cipher_b64>. Bila tidak ada kunci induk,
// nilai disimpan apa adanya dengan awalan raw: supaya UI tetap bisa melaporkan
// bahwa enkripsi tidak aktif.
const PREFIX = 'v1:';
const RAW_PREFIX = 'raw:';

function seed() {
  return String(process.env.CREDENTIALS_KEY || process.env.SESSION_SECRET || '').trim();
}

function masterKey() {
  const raw = seed();
  if (!raw) return null;
  return crypto.createHash('sha256').update(`artikelin-vault:${raw}`).digest();
}

function encryptionMode() {
  return masterKey() ? 'aes-256-gcm' : 'plain';
}

function isEncrypted(value) {
  return typeof value === 'string' && (value.startsWith(PREFIX) || value.startsWith(RAW_PREFIX));
}

function encrypt(plain) {
  const text = String(plain ?? '');
  if (!text) return null;
  const key = masterKey();
  if (!key) return `${RAW_PREFIX}${text}`;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return `${PREFIX}${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
}

function decrypt(value) {
  if (!value) return '';
  const text = String(value);
  if (text.startsWith(RAW_PREFIX)) return text.slice(RAW_PREFIX.length);
  if (!text.startsWith(PREFIX)) return text;
  const key = masterKey();
  if (!key) throw new Error('CREDENTIALS_KEY belum diset, kredensial tersimpan tidak bisa dibuka');
  const [ivB64, tagB64, dataB64] = text.slice(PREFIX.length).split(':');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64 || '', 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64 || '', 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64 || '', 'base64')), decipher.final()]).toString('utf8');
}

module.exports = { encrypt, decrypt, isEncrypted, encryptionMode, enabled: () => Boolean(masterKey()) };
