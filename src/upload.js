const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const multer = require('multer');
const config = require('./config');
const { HttpError } = require('./utils/http');

const single = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: 1, fields: 3, fieldSize: 1024 },
}).single('bukti');

// Tipe ditentukan dari isi berkas, bukan dari nama atau Content-Type kiriman klien
function detectExtension(buf) {
  if (buf.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  return null;
}

const filePath = (name) => path.join(config.uploadDir, path.basename(name));

async function save(file) {
  if (!file) throw new HttpError(400, 'Foto bukti wajib diunggah (field: bukti)');
  const ext = detectExtension(file.buffer);
  if (!ext) throw new HttpError(400, 'Berkas harus berupa gambar JPG, JPEG, atau PNG');
  const name = `${crypto.randomUUID()}.${ext}`;
  await fs.mkdir(config.uploadDir, { recursive: true });
  await fs.writeFile(filePath(name), file.buffer, { flag: 'wx' });
  return name;
}

const remove = (name) => (name ? fs.rm(filePath(name), { force: true }) : Promise.resolve());

module.exports = { single, save, remove, filePath };
