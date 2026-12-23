const config = require('./config');
const app = require('./app');

app.listen(config.port, (err) => {
  if (err) throw err;
  console.log(`KasRT API berjalan di http://localhost:${config.port}`);
});
