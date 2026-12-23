const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const config = require('./config');
const db = require('./db');
const { HttpError } = require('./utils/http');

// Berubah saat password diganti, sehingga token lama otomatis tidak berlaku
const fingerprint = (hash) => crypto.createHash('sha256').update(hash).digest('hex').slice(0, 16);

function signToken(user) {
  return jwt.sign(
    { role: user.role, pv: fingerprint(user.password_hash) },
    config.jwtSecret,
    { algorithm: 'HS256', expiresIn: config.jwtExpiresIn, subject: user.id },
  );
}

async function authenticate(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) throw new HttpError(401, 'Silakan login terlebih dahulu');

  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    throw new HttpError(401, 'Sesi tidak valid atau sudah berakhir');
  }

  // Status dan peran selalu dibaca dari database, bukan hanya dari payload
  const { rows } = await db.query(
    'SELECT id, role, status_akun, password_hash, must_change_password FROM users WHERE id = $1',
    [payload.sub],
  );
  const user = rows[0];
  if (!user || user.status_akun !== 'AKTIF' || fingerprint(user.password_hash) !== payload.pv) {
    throw new HttpError(401, 'Sesi tidak valid atau akun tidak aktif');
  }
  req.user = user;
  next();
}

function passwordSudahDiganti(req, res, next) {
  if (req.user.must_change_password) {
    throw new HttpError(403, 'Ganti password sementara terlebih dahulu', 'WAJIB_GANTI_PASSWORD');
  }
  next();
}

const requireRole = (role) => (req, res, next) => {
  if (req.user.role !== role) throw new HttpError(403, 'Anda tidak memiliki akses');
  next();
};

module.exports = { signToken, authenticate, passwordSudahDiganti, requireRole };
