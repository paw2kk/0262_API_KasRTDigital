const router = require('express').Router();
const bcrypt = require('bcrypt');
const { rateLimit } = require('express-rate-limit');
const db = require('../db');
const v = require('../utils/validate');
const { HttpError } = require('../utils/http');
const { signToken } = require('../auth');

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Terlalu banyak percobaan, coba lagi nanti' },
});

// Menyamakan waktu respons saat NIK tidak terdaftar
const DUMMY_HASH = bcrypt.hashSync('dummy-password', 12);

router.post('/register', limiter, async (req, res) => {
  const body = req.body ?? {};
  const nik = v.nik(body.nik);
  const nama = v.text(body.nama_lengkap, 'Nama lengkap', 120);
  const noHp = v.phone(body.no_hp);
  const hash = await bcrypt.hash(v.password(body.password), 12);

  // role dan status ditentukan server, tidak diambil dari request
  await db.query(
    `INSERT INTO users (nik, nama_lengkap, no_hp, password_hash, role, status_akun)
     VALUES ($1, $2, $3, $4, 'WARGA', 'MENUNGGU_VERIFIKASI')`,
    [nik, nama, noHp, hash],
  );
  res.status(201).json({ message: 'Pendaftaran berhasil, menunggu verifikasi Bendahara' });
});

router.post('/login', limiter, async (req, res) => {
  const { nik, password } = req.body ?? {};
  if (typeof nik !== 'string' || typeof password !== 'string' || !nik || !password) {
    throw new HttpError(400, 'NIK dan password wajib diisi');
  }
  const { rows } = await db.query('SELECT * FROM users WHERE nik = $1', [nik.replace(/\0/g, '')]);
  const user = rows[0];
  const cocok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !cocok) throw new HttpError(401, 'NIK atau password salah');
  if (user.status_akun === 'MENUNGGU_VERIFIKASI') {
    throw new HttpError(403, 'Akun belum diverifikasi Bendahara');
  }
  if (user.status_akun === 'NONAKTIF') throw new HttpError(403, 'Akun telah dinonaktifkan');

  res.json({
    token: signToken(user),
    user: {
      id: user.id,
      nama_lengkap: user.nama_lengkap,
      role: user.role,
      must_change_password: user.must_change_password,
    },
  });
});

module.exports = router;
