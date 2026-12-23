const router = require('express').Router();
const db = require('../db');
const v = require('../utils/validate');
const { HttpError } = require('../utils/http');

router.get('/dashboard', async (req, res) => {
  const { rows } = await db.query(`
    SELECT
      (SELECT count(DISTINCT u.id) FROM users u JOIN tagihan t ON t.user_id = u.id
        WHERE u.role = 'WARGA' AND u.status_akun = 'AKTIF'
          AND t.status_tagihan IN ('BELUM_BAYAR','DITOLAK'))::int AS warga_menunggak,
      (SELECT count(*) FROM pembayaran
        WHERE status_verifikasi = 'MENUNGGU_VERIFIKASI')::int AS menunggu_verifikasi`);
  res.json(rows[0]);
});

router.get('/dashboard/menunggak', async (req, res) => {
  const { rows } = await db.query(`
    SELECT u.id, u.nama_lengkap, u.no_hp,
           count(*)::int AS jumlah_tagihan, sum(t.nominal_tagihan) AS total_tunggakan
    FROM users u JOIN tagihan t ON t.user_id = u.id
    WHERE u.role = 'WARGA' AND u.status_akun = 'AKTIF'
      AND t.status_tagihan IN ('BELUM_BAYAR','DITOLAK')
    GROUP BY u.id ORDER BY total_tunggakan DESC`);
  res.json(rows);
});

router.get('/pembayaran', async (req, res) => {
  const status = String(req.query.status || 'MENUNGGU_VERIFIKASI').replace(/\0/g, '');
  const { rows } = await db.query(
    `SELECT p.id, p.tagihan_id, p.bukti_url, p.bukti_filename, p.status_verifikasi,
            p.alasan_penolakan, p.uploaded_at, u.nama_lengkap, j.nama_iuran,
            t.periode_bulan, t.periode_tahun, t.nominal_tagihan
     FROM pembayaran p
     JOIN tagihan t ON t.id = p.tagihan_id
     JOIN users u ON u.id = t.user_id
     JOIN jenis_iuran j ON j.id = t.jenis_iuran_id
     WHERE p.status_verifikasi = $1 ORDER BY p.uploaded_at`,
    [status],
  );
  res.json(rows);
});

function verifikasi(disetujui) {
  return async (req, res) => {
    const id = v.uuid(req.params.id);
    // Memastikan foto yang diputuskan sama dengan foto yang sudah dilihat
    const filename = v.text(req.body?.bukti_filename, 'bukti_filename', 255);
    const alasan = disetujui ? null : v.text(req.body?.alasan_penolakan, 'Alasan penolakan', 500);

    await db.transaction(async (client) => {
      // Urutan kunci sama dengan sisi warga: baris tagihan lebih dulu
      const tagihan = await client.query(
        `SELECT t.id FROM tagihan t JOIN pembayaran p ON p.tagihan_id = t.id
         WHERE p.id = $1 FOR UPDATE OF t`, [id],
      );
      if (!tagihan.rowCount) throw new HttpError(404, 'Pembayaran tidak ditemukan');

      const hasil = await client.query(
        `UPDATE pembayaran SET status_verifikasi = $2, alasan_penolakan = $3,
           verified_by = $4, verified_at = now(), updated_at = now()
         WHERE id = $1 AND status_verifikasi = 'MENUNGGU_VERIFIKASI' AND bukti_filename = $5`,
        [id, disetujui ? 'DISETUJUI' : 'DITOLAK', alasan, req.user.id, filename],
      );
      if (!hasil.rowCount) {
        throw new HttpError(409, 'Pembayaran sudah diproses atau bukti telah diganti, muat ulang data');
      }
      await client.query(
        'UPDATE tagihan SET status_tagihan = $2, updated_at = now() WHERE id = $1',
        [tagihan.rows[0].id, disetujui ? 'LUNAS' : 'DITOLAK'],
      );
    });
    res.json({ status_tagihan: disetujui ? 'LUNAS' : 'DITOLAK' });
  };
}

router.post('/pembayaran/:id/setujui', verifikasi(true));
router.post('/pembayaran/:id/tolak', verifikasi(false));

module.exports = router;
