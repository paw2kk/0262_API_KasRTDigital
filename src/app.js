const express = require('express');
const helmet = require('helmet');
const multer = require('multer');
const { HttpError } = require('./utils/http');
const { authenticate, passwordSudahDiganti, requireRole } = require('./auth');

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(express.json({ limit: '10kb' }));

app.get('/health', (req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/profile', authenticate, require('./routes/profile'));

app.use('/api', authenticate, passwordSudahDiganti);
app.use('/api/jenis-iuran', require('./routes/jenisIuran'));
app.use('/api/tagihan', require('./routes/tagihan'));
app.use('/api/warga', requireRole('BENDAHARA'), require('./routes/warga'));
app.use('/api', requireRole('BENDAHARA'), require('./routes/bendahara'));

app.use((req, res) => res.status(404).json({ message: 'Endpoint tidak ditemukan' }));

const DUPLIKAT = {
  users_nik_key: 'NIK sudah terdaftar',
  jenis_iuran_nama_iuran_key: 'Nama iuran sudah digunakan',
  uq_nama_iuran_ci: 'Nama iuran sudah digunakan',
};

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof HttpError) {
    return res.status(err.status).json({ message: err.message, code: err.code });
  }
  if (err instanceof multer.MulterError) {
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'Ukuran foto maksimal 2 MB' : 'Unggahan tidak valid';
    return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ message });
  }
  if (err.code === '23505' && DUPLIKAT[err.constraint]) {
    return res.status(409).json({ message: DUPLIKAT[err.constraint] });
  }
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ message: 'Permintaan tidak valid' });
  }
  console.error(err);
  res.status(500).json({ message: 'Terjadi kesalahan pada server' });
});

module.exports = app;
