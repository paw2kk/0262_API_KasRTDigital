const router = require('express').Router();
const db = require('../db');
const v = require('../utils/validate');
const upload = require('../upload');
const { HttpError } = require('../utils/http');
const { requireRole } = require('../auth');

const warga = requireRole('WARGA');
const bendahara = requireRole('BENDAHARA');

const SELECT = `
  SELECT t.id, t.periode_bulan, t.periode_tahun, t.nominal_tagihan, t.status_tagihan,
         t.jenis_iuran_id, j.nama_iuran,
         p.bukti_url, p.bukti_filename, p.bukti_local_path, p.alasan_penolakan, p.uploaded_at
  FROM tagihan t
  JOIN jenis_iuran j ON j.id = t.jenis_iuran_id
  LEFT JOIN pembayaran p ON p.tagihan_id = t.id`;

// Pembuatan massal: satu statement, atomik, dan aman dari duplikasi
router.post('/massal', bendahara, async (req, res) => {
  const body = req.body ?? {};
  const jenisId = v.uuid(body.jenis_iuran_id, 'Jenis iuran');
  const bulan = v.integer(body.periode_bulan, 'Bulan', 1, 12);
  const tahun = v.integer(body.periode_tahun, 'Tahun', 2000, 2100);

  const jenis = await db.query('SELECT 1 FROM jenis_iuran WHERE id = $1', [jenisId]);
  if (!jenis.rowCount) throw new HttpError(404, 'Jenis iuran tidak ditemukan');

  const { rowCount } = await db.query(
    `INSERT INTO tagihan (user_id, jenis_iuran_id, periode_bulan, periode_tahun, nominal_tagihan)
     SELECT u.id, j.id, $2, $3, j.nominal
     FROM users u CROSS JOIN jenis_iuran j
     WHERE u.role = 'WARGA' AND u.status_akun = 'AKTIF' AND j.id = $1
     ON CONFLICT (user_id, jenis_iuran_id, periode_bulan, periode_tahun) DO NOTHING`,
    [jenisId, bulan, tahun],
  );
  res.status(201).json({ jumlah_dibuat: rowCount });
});

// Riwayat milik warga yang login, lengkap dengan pencarian dan filter
router.get('/saya', warga, async (req, res) => {
  const params = [req.user.id];
  const where = ['t.user_id = $1'];
  const tambah = (kondisi, nilai) => {
    params.push(nilai);
    where.push(kondisi.replace('?', `$${params.length}`));
  };
  const q = req.query;
  if (q.q) tambah('j.nama_iuran ILIKE ?', v.likePattern(q.q));
  if (q.bulan) tambah('t.periode_bulan = ?', v.integer(q.bulan, 'Bulan', 1, 12));
  if (q.tahun) tambah('t.periode_tahun = ?', v.integer(q.tahun, 'Tahun', 2000, 2100));
  if (q.jenis_iuran_id) tambah('t.jenis_iuran_id = ?', v.uuid(q.jenis_iuran_id, 'Jenis iuran'));
  if (q.status) tambah('t.status_tagihan = ?', String(q.status).replace(/\0/g, ''));

  const { rows } = await db.query(
    `${SELECT} WHERE ${where.join(' AND ')}
     ORDER BY t.periode_tahun DESC, t.periode_bulan DESC, j.nama_iuran`,
    params,
  );
  res.json(rows);
});

// Kunci baris tagihan dan pastikan memang milik warga ini
async function kunciMilikSendiri(client, tagihanId, userId) {
  const { rows } = await client.query(
    `SELECT t.status_tagihan, p.bukti_filename
     FROM tagihan t LEFT JOIN pembayaran p ON p.tagihan_id = t.id
     WHERE t.id = $1 AND t.user_id = $2
     FOR UPDATE OF t`,
    [tagihanId, userId],
  );
  // 404 (bukan 403) agar keberadaan tagihan orang lain tidak terbongkar
  if (!rows[0]) throw new HttpError(404, 'Tagihan tidak ditemukan');
  return rows[0];
}

const setStatus = (client, id, status) => client.query(
  'UPDATE tagihan SET status_tagihan = $2, updated_at = now() WHERE id = $1', [id, status],
);

function simpanBukti(statusDiizinkan, pesan) {
  return async (req, res) => {
    const id = v.uuid(req.params.id);
    const localPath = req.body?.bukti_local_path
      ? v.text(req.body.bukti_local_path, 'Path lokal', 500) : null;
    let baru;
    let lama;
    try {
      await db.transaction(async (client) => {
        const tagihan = await kunciMilikSendiri(client, id, req.user.id);
        if (!statusDiizinkan.includes(tagihan.status_tagihan)) throw new HttpError(409, pesan);
        baru = await upload.save(req.file);
        lama = tagihan.bukti_filename;
        await client.query(
          `INSERT INTO pembayaran (tagihan_id, bukti_url, bukti_filename, bukti_local_path)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (tagihan_id) DO UPDATE SET
             bukti_url = EXCLUDED.bukti_url,
             bukti_filename = EXCLUDED.bukti_filename,
             bukti_local_path = EXCLUDED.bukti_local_path,
             status_verifikasi = 'MENUNGGU_VERIFIKASI',
             alasan_penolakan = NULL, verified_by = NULL, verified_at = NULL,
             updated_at = now()`,
          [id, `/api/tagihan/${id}/bukti`, baru, localPath],
        );
        await setStatus(client, id, 'MENUNGGU_VERIFIKASI');
      });
    } catch (err) {
      await upload.remove(baru);
      throw err;
    }
    await upload.remove(lama);
    res.status(req.method === 'POST' ? 201 : 200).json({
      status_tagihan: 'MENUNGGU_VERIFIKASI',
      bukti_url: `/api/tagihan/${id}/bukti`,
      bukti_filename: baru,
    });
  };
}

router.post('/:id/bukti', warga, upload.single, simpanBukti(
  ['BELUM_BAYAR', 'DITOLAK'], 'Bukti hanya bisa diunggah untuk tagihan belum bayar atau ditolak',
));
router.put('/:id/bukti', warga, upload.single, simpanBukti(
  ['MENUNGGU_VERIFIKASI'], 'Bukti hanya bisa diubah saat menunggu verifikasi',
));

router.delete('/:id/bukti', warga, async (req, res) => {
  const id = v.uuid(req.params.id);
  const lama = await db.transaction(async (client) => {
    const tagihan = await kunciMilikSendiri(client, id, req.user.id);
    if (tagihan.status_tagihan !== 'MENUNGGU_VERIFIKASI') {
      throw new HttpError(409, 'Bukti hanya bisa dihapus saat menunggu verifikasi');
    }
    await client.query('DELETE FROM pembayaran WHERE tagihan_id = $1', [id]);
    await setStatus(client, id, 'BELUM_BAYAR');
    return tagihan.bukti_filename;
  });
  await upload.remove(lama);
  res.status(204).end();
});

// Foto hanya bisa diakses pemilik tagihan atau Bendahara
router.get('/:id/bukti', async (req, res) => {
  const { rows } = await db.query(
    `SELECT p.bukti_filename FROM pembayaran p JOIN tagihan t ON t.id = p.tagihan_id
     WHERE t.id = $1 AND ($2 = 'BENDAHARA' OR t.user_id = $3)`,
    [v.uuid(req.params.id), req.user.role, req.user.id],
  );
  if (!rows[0]) throw new HttpError(404, 'Bukti tidak ditemukan');
  res.set('Cache-Control', 'private, no-store');
  res.sendFile(upload.filePath(rows[0].bukti_filename));
});

module.exports = router;
