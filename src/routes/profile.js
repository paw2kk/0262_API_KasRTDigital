const router = require('express').Router();
const bcrypt = require('bcrypt');
const db = require('../db');
const v = require('../utils/validate');
const { HttpError } = require('../utils/http');
const { signToken } = require('../auth');

const KOLOM = 'id, nik, nama_lengkap, no_hp, role, status_akun, must_change_password';

// ID selalu diambil dari token, sehingga warga tidak bisa menyentuh profil orang lain
router.get('/', async (req, res) => {
  const { rows } = await db.query(`SELECT ${KOLOM} FROM users WHERE id = $1`, [req.user.id]);
  res.json(rows[0]);
});

router.patch('/', async (req, res) => {
  const body = req.body ?? {};
  const nama = body.nama_lengkap === undefined ? null : v.text(body.nama_lengkap, 'Nama lengkap', 120);
  const noHp = body.no_hp === undefined ? null : v.phone(body.no_hp);

  let hash = null;
  if (body.password_baru !== undefined) {
    const baru = v.password(body.password_baru);
    const lamaCocok = typeof body.password_lama === 'string'
      && await bcrypt.compare(body.password_lama, req.user.password_hash);
    if (!lamaCocok) throw new HttpError(400, 'Password lama salah');
    if (baru === body.password_lama) throw new HttpError(400, 'Password baru harus berbeda');
    hash = await bcrypt.hash(baru, 12);
  }

  const { rows } = await db.query(
    `UPDATE users SET
       nama_lengkap = COALESCE($2, nama_lengkap),
       no_hp = COALESCE($3, no_hp),
       password_hash = COALESCE($4, password_hash),
       must_change_password = CASE WHEN $4::text IS NULL THEN must_change_password ELSE FALSE END,
       updated_at = now()
     WHERE id = $1
     RETURNING ${KOLOM}, password_hash`,
    [req.user.id, nama, noHp, hash],
  );
  const { password_hash: passwordHash, ...user } = rows[0];
  // Ganti password membatalkan token lama, jadi kirim token baru
  res.json({ user, ...(hash && { token: signToken({ ...user, password_hash: passwordHash }) }) });
});

module.exports = router;
