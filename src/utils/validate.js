const { HttpError } = require('./http');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const gagal = (msg) => { throw new HttpError(400, msg); };

function text(value, label, max) {
  if (typeof value !== 'string' || !value.trim()) gagal(`${label} wajib diisi`);
  const v = value.trim();
  if (v.includes('\0')) gagal(`${label} mengandung karakter tidak valid`);
  if (v.length > max) gagal(`${label} maksimal ${max} karakter`);
  return v;
}

function nik(value) {
  if (typeof value !== 'string' || !/^\d{16}$/.test(value)) gagal('NIK harus 16 digit angka');
  return value;
}

function phone(value) {
  if (typeof value !== 'string' || !/^\+?\d{9,15}$/.test(value)) {
    gagal('Nomor HP harus 9 sampai 15 digit angka');
  }
  return value;
}

function password(value) {
  if (typeof value !== 'string' || value.length < 8) gagal('Password minimal 8 karakter');
  // bcrypt hanya memproses 72 byte pertama
  if (Buffer.byteLength(value) > 72) gagal('Password terlalu panjang');
  return value;
}

function uuid(value, label = 'ID') {
  if (typeof value !== 'string' || !UUID.test(value)) gagal(`${label} tidak valid`);
  return value;
}

function integer(value, label, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) gagal(`${label} harus ${min} sampai ${max}`);
  return n;
}

function money(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0.01 || n > 9999999999.99) {
    gagal('Nominal harus lebih dari 0');
  }
  return Math.round(n * 100) / 100;
}

// Cegah karakter % dan _ dibaca sebagai wildcard pada ILIKE
const likePattern = (value) => `%${String(value).replace(/\0/g, '').replace(/[\\%_]/g, '\\$&')}%`;

module.exports = { text, nik, phone, password, uuid, integer, money, likePattern };
