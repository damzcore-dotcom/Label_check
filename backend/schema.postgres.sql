-- ============================================================================
-- Skema Database PostgreSQL — Sistem Verifikasi Hangtag dan Care Label
-- Acuan: PRD Final v0.3 Bagian 10 & 11 (Arsitektur Teknis & Model Data)
-- ============================================================================

CREATE TABLE IF NOT EXISTS users (
  username VARCHAR(64) PRIMARY KEY,
  name VARCHAR(128) NOT NULL,
  role VARCHAR(32) NOT NULL,
  password_hash VARCHAR(128) NOT NULL,
  salt VARCHAR(64) NOT NULL,
  disabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  token VARCHAR(96) PRIMARY KEY,
  username VARCHAR(64) NOT NULL REFERENCES users(username) ON DELETE CASCADE,
  device_token VARCHAR(64),
  created_at BIGINT NOT NULL,
  last_active BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
  id VARCHAR(32) PRIMARY KEY,
  token VARCHAR(64) NOT NULL UNIQUE,
  owner VARCHAR(128) NOT NULL,
  type VARCHAR(128) NOT NULL,
  registered DATE NOT NULL,
  last_active VARCHAR(32) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS access_matrix (
  sort_order INTEGER NOT NULL,
  menu_id VARCHAR(32) PRIMARY KEY,
  label VARCHAR(128) NOT NULL,
  ui VARCHAR(16) NOT NULL,
  roles_json JSONB NOT NULL,
  perms_json JSONB NOT NULL,
  perm_options_json JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key VARCHAR(64) PRIMARY KEY,
  value_json JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
  job_code VARCHAR(32) PRIMARY KEY,
  buyer VARCHAR(128) NOT NULL,
  sub_brand VARCHAR(32),
  style VARCHAR(64) NOT NULL,
  season VARCHAR(32),
  buyer_pos_json JSONB NOT NULL DEFAULT '[]',
  bom_required_json JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pos (
  po_number VARCHAR(64) PRIMARY KEY,
  job_code VARCHAR(32) REFERENCES jobs(job_code) ON DELETE SET NULL,
  vpo_number VARCHAR(64),
  buyer_po VARCHAR(64),
  buyer VARCHAR(128) NOT NULL,
  supplier VARCHAR(128) NOT NULL,
  style VARCHAR(64) NOT NULL,
  color VARCHAR(128) NOT NULL,
  label_type VARCHAR(96) NOT NULL,
  market VARCHAR(16) NOT NULL,
  garment_part VARCHAR(16) DEFAULT 'ALL',
  wave VARCHAR(32) DEFAULT 'Wave 1',
  has_barcode BOOLEAN NOT NULL DEFAULT TRUE,
  claim_window_days INTEGER NOT NULL DEFAULT 7,
  active_revision VARCHAR(16) NOT NULL
);

CREATE TABLE IF NOT EXISTS po_items (
  id SERIAL PRIMARY KEY,
  po_number VARCHAR(64) NOT NULL REFERENCES pos(po_number) ON DELETE CASCADE,
  upc VARCHAR(20) NOT NULL,
  master_upc VARCHAR(20),
  case_upc VARCHAR(20),
  upc_status VARCHAR(24) NOT NULL DEFAULT 'VALID',
  size VARCHAR(32) NOT NULL,
  color VARCHAR(64) NOT NULL,
  label_type VARCHAR(96) NOT NULL,
  qty INTEGER NOT NULL,
  garment_qty INTEGER,
  ordered_qty INTEGER,
  carton_no VARCHAR(32)
);

CREATE TABLE IF NOT EXISTS packing_lists (
  id VARCHAR(48) PRIMARY KEY,
  po_number VARCHAR(64) NOT NULL REFERENCES pos(po_number) ON DELETE CASCADE,
  job_code VARCHAR(32),
  dn_number VARCHAR(64),
  supplier VARCHAR(128),
  received_date DATE NOT NULL,
  claim_deadline DATE,
  file_name TEXT,
  file_hash VARCHAR(128),
  items_json JSONB NOT NULL DEFAULT '[]',
  total_qty INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS po_revisions (
  id SERIAL PRIMARY KEY,
  po_number VARCHAR(64) NOT NULL REFERENCES pos(po_number) ON DELETE CASCADE,
  rev VARCHAR(16) NOT NULL,
  date DATE NOT NULL,
  status VARCHAR(32) NOT NULL,
  by_user VARCHAR(128) NOT NULL,
  file_name TEXT,
  file_hash VARCHAR(128),
  diff_json JSONB,
  items_json JSONB,
  validation_json JSONB
);

CREATE TABLE IF NOT EXISTS sample_requests (
  id VARCHAR(32) PRIMARY KEY,
  sort_order INTEGER NOT NULL DEFAULT 0,
  buyer VARCHAR(128) NOT NULL,
  style VARCHAR(64) NOT NULL,
  color VARCHAR(64) NOT NULL,
  size VARCHAR(32) NOT NULL,
  qty INTEGER NOT NULL,
  required_labels_json JSONB NOT NULL,
  ship_date DATE NOT NULL,
  status VARCHAR(32) NOT NULL,
  source VARCHAR(64),
  created_by VARCHAR(128) NOT NULL,
  bag_code VARCHAR(32),
  decision VARCHAR(32),
  decision_note TEXT,
  held_since DATE,
  history_json JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS receipts (
  id VARCHAR(32) PRIMARY KEY,
  sort_order INTEGER NOT NULL DEFAULT 0,
  po_number VARCHAR(64) NOT NULL,
  supplier VARCHAR(128) NOT NULL,
  style VARCHAR(64) NOT NULL,
  date DATE NOT NULL,
  decision VARCHAR(32) NOT NULL,
  officer VARCHAR(128) NOT NULL,
  samples INTEGER NOT NULL,
  failed INTEGER NOT NULL,
  revision VARCHAR(16),
  held_since DATE,
  proposal VARCHAR(32),
  note TEXT
);

CREATE TABLE IF NOT EXISTS evidence_photos (
  id SERIAL PRIMARY KEY,
  po_number VARCHAR(64) NOT NULL,
  upc VARCHAR(16) NOT NULL,
  box INTEGER,
  user_name VARCHAR(128) NOT NULL,
  file_path TEXT NOT NULL,
  sha256 VARCHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  at VARCHAR(32) NOT NULL,
  user_name VARCHAR(128) NOT NULL,
  action TEXT NOT NULL,
  object VARCHAR(128) NOT NULL
);

