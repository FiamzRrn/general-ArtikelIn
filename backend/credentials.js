const crypto = require('crypto');

// Application Password WordPress disimpan terenkripsi (AES-256-GCM) supaya dump
// database tidak langsung membocorkan kredensial semua user.
const PREFIX = 'enc:v1:';

function key() {
  const raw = process.env.CREDENTIALS_KEY;
  if (!raw) return null;
  const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (buf.length !== 32) {
    throw new Error('CREDENTIALS_KEY harus 32 byte (hex 64 karakter atau base64 44 karakter)');
  }
  return buf;
}

function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

function encrypt(plain) {
  const k = key();
  if (!k) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', k, iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return PREFIX + [iv, cipher.getAuthTag(), enc].map(b => b.toString('base64')).join(':');
}

function decrypt(value) {
  if (!isEncrypted(value)) return value;
  const k = key();
  if (!k) throw new Error('CREDENTIALS_KEY belum diset, kredensial tersimpan tidak bisa dibuka');
  const [ivB64, tagB64, dataB64] = value.slice(PREFIX.length).split(':');
  const decipher = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
}

module.exports = { encrypt, decrypt, isEncrypted, enabled: () => Boolean(process.env.CREDENTIALS_KEY) };
