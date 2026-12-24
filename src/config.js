const path = require('node:path');

const wajib = ['DB_NAME', 'DB_USER', 'DB_PASSWORD', 'JWT_SECRET'];
const kosong = wajib.filter((k) => !process.env[k]);
if (kosong.length) throw new Error(`Variabel .env belum diisi: ${kosong.join(', ')}`);
if (process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET minimal 32 karakter');

module.exports = {
  port: Number(process.env.PORT) || 3000,
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 5432,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  },
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '15m',
  refreshTokenDays: Number(process.env.REFRESH_TOKEN_DAYS) || 7,
  uploadDir: path.resolve(__dirname, '..', 'uploads'),
  maxUploadBytes: 2 * 1024 * 1024,
};
