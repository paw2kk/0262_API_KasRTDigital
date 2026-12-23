const bcrypt = require('bcrypt');
const { pool } = require('../src/db');
const v = require('../src/utils/validate');

async function main() {
  const e = process.env;
  const data = [
    v.nik(e.BENDAHARA_NIK),
    v.text(e.BENDAHARA_NAMA, 'BENDAHARA_NAMA', 120),
    v.phone(e.BENDAHARA_NO_HP),
    await bcrypt.hash(v.password(e.BENDAHARA_PASSWORD), 12),
  ];
  await pool.query(
    `INSERT INTO users (nik, nama_lengkap, no_hp, password_hash, role, status_akun)
     VALUES ($1, $2, $3, $4, 'BENDAHARA', 'AKTIF')`,
    data,
  );
  console.log('Akun Bendahara berhasil dibuat');
}

main()
  .catch((err) => {
    console.error(err.code === '23505' ? 'Bendahara atau NIK tersebut sudah ada' : err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
