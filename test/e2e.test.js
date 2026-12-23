// Jalankan hanya pada database pengembangan: tes menambah data uji
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const { pool } = require('../src/db');

let server;
let base;

async function call(method, url, { token, body, form } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: form ?? (body && JSON.stringify(body)),
  });
  const isJson = res.headers.get('content-type')?.includes('application/json');
  return { status: res.status, data: isJson ? await res.json() : await res.arrayBuffer() };
}

const png = () => {
  const form = new FormData();
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  form.append('bukti', new Blob([bytes], { type: 'image/png' }), 'bukti.png');
  return form;
};
const acakNik = () => String(Math.floor(Math.random() * 1e16)).padStart(16, '0');
const login = async (nik, password) => (await call('POST', '/api/auth/login', { body: { nik, password } }));

test.before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  server.close();
  await pool.end();
});

test('alur utama dan kontrol akses', async () => {
  const e = process.env;
  const admin = (await login(e.BENDAHARA_NIK, e.BENDAHARA_PASSWORD)).data.token;
  assert.ok(admin, 'jalankan npm run seed terlebih dahulu');

  const nik = acakNik();
  const daftar = { nik, nama_lengkap: 'Warga Uji', no_hp: '081234567890', password: 'rahasia123', role: 'BENDAHARA' };
  assert.equal((await call('POST', '/api/auth/register', { body: daftar })).status, 201);
  assert.equal((await call('POST', '/api/auth/register', { body: daftar })).status, 409);
  assert.equal((await login(nik, 'rahasia123')).status, 403);

  const list = await call('GET', `/api/warga?q=${nik}`, { token: admin });
  const wargaId = list.data[0].id;
  assert.equal((await call('POST', `/api/warga/${wargaId}/setujui`, { token: admin })).status, 200);
  const masuk = await login(nik, 'rahasia123');
  assert.equal(masuk.data.user.role, 'WARGA');
  const warga = masuk.data.token;
  assert.equal((await call('GET', '/api/warga', { token: warga })).status, 403);
  assert.equal((await call('GET', '/api/dashboard', { token: warga })).status, 403);

  const iuran = await call('POST', '/api/jenis-iuran', {
    token: admin, body: { nama_iuran: `Kebersihan ${nik}`, nominal: 25000, periode: 'Bulanan' },
  });
  assert.equal(iuran.status, 201);
  const periode = { jenis_iuran_id: iuran.data.id, periode_bulan: 12, periode_tahun: 2026 };
  const pertama = await call('POST', '/api/tagihan/massal', { token: admin, body: periode });
  assert.ok(pertama.data.jumlah_dibuat >= 1);
  const kedua = await call('POST', '/api/tagihan/massal', { token: admin, body: periode });
  assert.equal(kedua.data.jumlah_dibuat, 0);
  assert.equal((await call('DELETE', `/api/jenis-iuran/${iuran.data.id}`, { token: admin })).status, 409);

  const tagihan = (await call('GET', `/api/tagihan/saya?jenis_iuran_id=${iuran.data.id}`, { token: warga })).data[0];
  const bukti = `/api/tagihan/${tagihan.id}/bukti`;

  const palsu = new FormData();
  palsu.append('bukti', new Blob(['<script>'], { type: 'image/png' }), 'x.png');
  assert.equal((await call('POST', bukti, { token: warga, form: palsu })).status, 400);
  const besar = new FormData();
  besar.append('bukti', new Blob([Buffer.alloc(2 * 1024 * 1024 + 1)]), 'besar.png');
  assert.equal((await call('POST', bukti, { token: warga, form: besar })).status, 413);

  const unggah = await call('POST', bukti, { token: warga, form: png() });
  assert.equal(unggah.status, 201);
  assert.equal((await call('GET', bukti, { token: warga })).status, 200);
  assert.equal((await call('GET', bukti)).status, 401);

  // Warga lain (dibuat Bendahara) tidak boleh mengintip
  const nik2 = acakNik();
  const baru = await call('POST', '/api/warga', {
    token: admin, body: { nik: nik2, nama_lengkap: 'Warga Dua', no_hp: '081200000000' },
  });
  let token2 = (await login(nik2, baru.data.password_sementara)).data.token;
  assert.equal((await call('GET', '/api/tagihan/saya', { token: token2 })).status, 403);
  const ganti = await call('PATCH', '/api/profile', {
    token: token2, body: { password_lama: baru.data.password_sementara, password_baru: 'passwordbaru1' },
  });
  assert.equal((await call('GET', '/api/profile', { token: token2 })).status, 401);
  token2 = ganti.data.token;
  assert.equal((await call('GET', bukti, { token: token2 })).status, 404);
  assert.equal((await call('DELETE', bukti, { token: token2 })).status, 404);

  const antrean = async () => (await call('GET', '/api/pembayaran', { token: admin })).data
    .find((p) => p.tagihan_id === tagihan.id);
  let bayar = await antrean();
  const ubah = await call('PUT', bukti, { token: warga, form: png() });
  assert.equal(ubah.status, 200);
  const usang = await call('POST', `/api/pembayaran/${bayar.id}/setujui`, {
    token: admin, body: { bukti_filename: bayar.bukti_filename },
  });
  assert.equal(usang.status, 409);

  bayar = await antrean();
  const putusan = { bukti_filename: bayar.bukti_filename };
  assert.equal((await call('POST', `/api/pembayaran/${bayar.id}/tolak`, { token: admin, body: putusan })).status, 400);
  const tolak = await call('POST', `/api/pembayaran/${bayar.id}/tolak`, {
    token: admin, body: { ...putusan, alasan_penolakan: 'Foto buram' },
  });
  assert.equal(tolak.data.status_tagihan, 'DITOLAK');

  assert.equal((await call('POST', bukti, { token: warga, form: png() })).status, 201);
  assert.equal((await call('DELETE', bukti, { token: warga })).status, 204);
  assert.equal((await call('POST', bukti, { token: warga, form: png() })).status, 201);
  bayar = await antrean();
  const setuju = await call('POST', `/api/pembayaran/${bayar.id}/setujui`, {
    token: admin, body: { bukti_filename: bayar.bukti_filename },
  });
  assert.equal(setuju.data.status_tagihan, 'LUNAS');
  assert.equal((await call('DELETE', bukti, { token: warga })).status, 409);

  assert.equal((await call('GET', '/api/dashboard', { token: admin })).status, 200);
  assert.equal((await call('GET', '/api/dashboard/menunggak', { token: admin })).status, 200);

  assert.equal((await call('POST', `/api/warga/${wargaId}/nonaktifkan`, { token: admin })).status, 200);
  assert.equal((await call('GET', '/api/tagihan/saya', { token: warga })).status, 401);
});
