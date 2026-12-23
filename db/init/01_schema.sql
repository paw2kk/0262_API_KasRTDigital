CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nik           VARCHAR(16)  NOT NULL UNIQUE CHECK (nik ~ '^[0-9]{16}$'),
  nama_lengkap  VARCHAR(120) NOT NULL,
  no_hp         VARCHAR(20)  NOT NULL,
  password_hash TEXT         NOT NULL,
  role          VARCHAR(20)  NOT NULL CHECK (role IN ('WARGA','BENDAHARA')),
  status_akun   VARCHAR(30)  NOT NULL
                CHECK (status_akun IN ('MENUNGGU_VERIFIKASI','AKTIF','NONAKTIF')),
  -- Tambahan di luar Kamus Data v0.1: untuk password sementara
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Satu RT hanya memiliki satu Bendahara aktif (SRS 2.6)
CREATE UNIQUE INDEX uq_satu_bendahara ON users (role)
  WHERE role = 'BENDAHARA' AND status_akun = 'AKTIF';

CREATE TABLE jenis_iuran (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by  UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  nama_iuran  VARCHAR(100)  NOT NULL UNIQUE,
  nominal     DECIMAL(12,2) NOT NULL CHECK (nominal > 0),
  periode     VARCHAR(30)   NOT NULL,
  deskripsi   TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_nama_iuran_ci ON jenis_iuran (lower(nama_iuran));

CREATE TABLE tagihan (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  jenis_iuran_id  UUID NOT NULL REFERENCES jenis_iuran(id) ON DELETE RESTRICT,
  periode_bulan   INT  NOT NULL CHECK (periode_bulan BETWEEN 1 AND 12),
  periode_tahun   INT  NOT NULL CHECK (periode_tahun BETWEEN 2000 AND 2100),
  nominal_tagihan DECIMAL(12,2) NOT NULL CHECK (nominal_tagihan > 0),
  status_tagihan  VARCHAR(30) NOT NULL DEFAULT 'BELUM_BAYAR'
                  CHECK (status_tagihan IN
                    ('BELUM_BAYAR','MENUNGGU_VERIFIKASI','LUNAS','DITOLAK')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_tagihan_periode
    UNIQUE (user_id, jenis_iuran_id, periode_bulan, periode_tahun)
);
CREATE INDEX idx_tagihan_status ON tagihan (status_tagihan);

CREATE TABLE pembayaran (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tagihan_id        UUID NOT NULL UNIQUE REFERENCES tagihan(id) ON DELETE CASCADE,
  verified_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  bukti_url         TEXT         NOT NULL,
  bukti_filename    VARCHAR(255) NOT NULL,
  bukti_local_path  TEXT,
  status_verifikasi VARCHAR(30)  NOT NULL DEFAULT 'MENUNGGU_VERIFIKASI'
                    CHECK (status_verifikasi IN
                      ('MENUNGGU_VERIFIKASI','DISETUJUI','DITOLAK')),
  alasan_penolakan  TEXT,
  verified_at       TIMESTAMPTZ,
  uploaded_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_alasan CHECK
    (status_verifikasi <> 'DITOLAK' OR length(trim(alasan_penolakan)) > 0)
);
