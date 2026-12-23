const { Pool, types } = require('pg');
const config = require('./config');

// DECIMAL(12,2) aman dikirim sebagai number di JSON
types.setTypeParser(types.builtins.NUMERIC, Number);

const pool = new Pool(config.db);
pool.on('error', (err) => console.error('Koneksi database bermasalah:', err.message));

async function transaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query: (text, params) => pool.query(text, params), transaction };
