const router = require('express').Router();
const db = require('../db');
const v = require('../utils/validate');
const { HttpError } = require('../utils/http');
const { requireRole } = require('../auth');

const bendahara = requireRole('BENDAHARA');

function baca(body = {}) {
  return [
    v.text(body.nama_iuran, 'Nama iuran', 100),
    v.money(body.nominal),
    v.text(body.periode, 'Periode', 30),
    body.deskripsi ? v.text(body.deskripsi, 'Deskripsi', 500) : null,
  ];
}

router.get('/', async (req, res) => {
  const { rows } = await db.query(
    'SELECT * FROM jenis_iuran WHERE nama_iuran ILIKE $1 ORDER BY nama_iuran',
    [v.likePattern(req.query.q ?? '')],
  );
  res.json(rows);
});

router.post('/', bendahara, async (req, res) => {
  const { rows } = await db.query(
    `INSERT INTO jenis_iuran (nama_iuran, nominal, periode, deskripsi, created_by)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [...baca(req.body), req.user.id],
  );
  res.status(201).json(rows[0]);
});

router.put('/:id', bendahara, async (req, res) => {
  const { rows } = await db.query(
    `UPDATE jenis_iuran SET nama_iuran = $1, nominal = $2, periode = $3,
       deskripsi = $4, updated_at = now() WHERE id = $5 RETURNING *`,
    [...baca(req.body), v.uuid(req.params.id)],
  );
  if (!rows[0]) throw new HttpError(404, 'Jenis iuran tidak ditemukan');
  res.json(rows[0]);
});

router.delete('/:id', bendahara, async (req, res) => {
  try {
    const { rowCount } = await db.query('DELETE FROM jenis_iuran WHERE id = $1', [v.uuid(req.params.id)]);
    if (!rowCount) throw new HttpError(404, 'Jenis iuran tidak ditemukan');
  } catch (err) {
    // 23001 = restrict_violation (PostgreSQL 18), 23503 = foreign_key_violation
    if (err.code === '23503' || err.code === '23001') {
      throw new HttpError(409, 'Jenis iuran sudah dipakai pada tagihan dan tidak dapat dihapus');
    }
    throw err;
  }
  res.status(204).end();
});

module.exports = router;
