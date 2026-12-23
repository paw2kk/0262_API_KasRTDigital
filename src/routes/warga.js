const router = require('express').Router();
const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const db = require('../db');
const v = require('../utils/validate');
const { HttpError } = require('../utils/http');

const KOLOM = 'id, nik, nama_lengkap, no_hp, status_akun, created_at';

router.get('/', async (req, res) => {
  const params = [];
  let where = "role = 'WARGA'";
  if (req.query.q) {
    params.push(v.likePattern(req.query.q));
    where += ` AND (nama_lengkap ILIKE $${params.length} OR nik ILIKE $${params.length})`;
  }
  if (req.query.status) {
    params.push(String(req.query.status).replace(/\0/g, ''));
    where += ` AND status_akun = $${params.length}`;
  }
  const { rows } = await db.query(
    `SELECT ${KOLOM} FROM users WHERE ${where} ORDER BY nama_lengkap`, params,
  );
  res.json(rows);
});

router.post('/', async (req, res) => {
  const body = req.body ?? {};
  const nik = v.nik(body.nik);
  const nama = v.text(body.nama_lengkap, 'Nama lengkap', 120);
  const noHp = v.phone(body.no_hp);
  const sementara = crypto.randomBytes(9).toString('base64url');
  const hash = await bcrypt.hash(sementara, 12);

  const { rows } = await db.query(
    `INSERT INTO users
       (nik, nama_lengkap, no_hp, password_hash, role, status_akun, must_change_password)
     VALUES ($1, $2, $3, $4, 'WARGA', 'AKTIF', TRUE)
     RETURNING ${KOLOM}`,
    [nik, nama, noHp, hash],
  );
  // Hanya ditampilkan sekali; Bendahara menyampaikannya ke warga
  res.status(201).json({ ...rows[0], password_sementara: sementara });
});

router.patch('/:id', async (req, res) => {
  const id = v.uuid(req.params.id);
  const body = req.body ?? {};
  const nik = body.nik === undefined ? null : v.nik(body.nik);
  const nama = body.nama_lengkap === undefined ? null : v.text(body.nama_lengkap, 'Nama lengkap', 120);
  const noHp = body.no_hp === undefined ? null : v.phone(body.no_hp);

  const { rows } = await db.query(
    `UPDATE users SET nik = COALESCE($2, nik), nama_lengkap = COALESCE($3, nama_lengkap),
       no_hp = COALESCE($4, no_hp), updated_at = now()
     WHERE id = $1 AND role = 'WARGA' RETURNING ${KOLOM}`,
    [id, nik, nama, noHp],
  );
  if (!rows[0]) throw new HttpError(404, 'Warga tidak ditemukan');
  res.json(rows[0]);
});

function ubahStatus(dari, ke) {
  return async (req, res) => {
    const { rows } = await db.query(
      `UPDATE users SET status_akun = $3, updated_at = now()
       WHERE id = $1 AND role = 'WARGA' AND status_akun = $2 RETURNING ${KOLOM}`,
      [v.uuid(req.params.id), dari, ke],
    );
    if (!rows[0]) throw new HttpError(409, `Warga tidak ditemukan atau statusnya bukan ${dari}`);
    res.json(rows[0]);
  };
}

router.post('/:id/setujui', ubahStatus('MENUNGGU_VERIFIKASI', 'AKTIF'));
router.post('/:id/nonaktifkan', ubahStatus('AKTIF', 'NONAKTIF'));
router.post('/:id/aktifkan', ubahStatus('NONAKTIF', 'AKTIF'));

module.exports = router;
