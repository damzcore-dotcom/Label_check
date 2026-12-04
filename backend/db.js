/*
 * Lapisan Database Relasional Backend LabelCheck (Node.js v24 built-in node:sqlite).
 * Menyimpan seluruh entitas PRD Bagian 11 secara permanen di storage/labelcheck.db
 * tanpa memerlukan instalasi paket eksternal.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const D = require('../frontend/js/data.js');
const R = require('../frontend/js/rules.js');
const Parsers = require('./parsers.js');

const ROOT_DIR = path.resolve(__dirname, '..');
const STORAGE_DIR = path.join(ROOT_DIR, 'storage');
const UPLOADS_DIR = path.join(STORAGE_DIR, 'uploads');
const EVIDENCE_DIR = path.join(STORAGE_DIR, 'evidence');
const SAMPLES_DIR = path.join(STORAGE_DIR, 'sample_files');
const SHIPMENTS_DIR = path.join(STORAGE_DIR, 'shipments');

function ensureDirs() {
  [STORAGE_DIR, UPLOADS_DIR, EVIDENCE_DIR, SAMPLES_DIR, SHIPMENTS_DIR].forEach((dir) => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  });
}

function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(String(password || ''), s, 32).toString('hex');
  return { salt: s, hash: h };
}

function verifyPassword(password, salt, expectedHash) {
  if (!salt || !expectedHash) return false;
  const h = crypto.scryptSync(String(password || ''), salt, 32).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(h, 'hex'), Buffer.from(expectedHash, 'hex'));
}

function nowStr() {
  const d = new Date();
  const p = (n) => (n < 10 ? '0' : '') + n;
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function todayStr() {
  return nowStr().slice(0, 10);
}

function createDbInstance(customDbPath, opts) {
  ensureDirs();
  const dbPath = customDbPath || path.join(STORAGE_DIR, 'labelcheck.db');
  const walFile = dbPath + '-wal';
  const shmFile = dbPath + '-shm';
  let db = new DatabaseSync(dbPath);
  // Proteksi otomatis terhadap file -wal/-shm yatim atau DB rusak pasca git pull
  const checkDbHealth = (conn) => {
    const qc = conn.prepare('PRAGMA quick_check(1)').get();
    const val = qc ? Object.values(qc)[0] : '';
    if (String(val).toLowerCase() !== 'ok') {
      throw new Error('database disk image is malformed (' + val + ')');
    }
  };
  try {
    checkDbHealth(db);
  } catch (initErr) {
    if (/malformed|corrupt/i.test(String(initErr && initErr.message))) {
      try { db.close(); } catch (_) {}
      // Tahap 1: bersihkan file -wal/-shm yatim lalu coba buka lagi
      try { if (fs.existsSync(walFile)) fs.unlinkSync(walFile); } catch (_) {}
      try { if (fs.existsSync(shmFile)) fs.unlinkSync(shmFile); } catch (_) {}
      db = new DatabaseSync(dbPath);
      try {
        checkDbHealth(db);
      } catch (stillBad) {
        // Tahap 2: jika berkas .db sendiri sudah korup, karantina ke backups lalu pulihkan bersih
        try { db.close(); } catch (_) {}
        const bdir = path.join(STORAGE_DIR, 'backups');
        if (!fs.existsSync(bdir)) fs.mkdirSync(bdir, { recursive: true });
        try {
          if (fs.existsSync(dbPath)) {
            fs.renameSync(dbPath, path.join(bdir, 'corrupt_' + Date.now() + '.db'));
          }
        } catch (_) {}
        db = new DatabaseSync(dbPath);
      }
    } else {
      throw initErr;
    }
  }
  const onChange = (opts && typeof opts.onChange === 'function') ? opts.onChange : null;
  function notifyChange(scope, detail) {
    if (onChange) {
      try { onChange({ scope: scope || 'all', detail: detail || null, at: Date.now() }); } catch (e) {}
    }
  }

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      username TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      disabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      device_token TEXT,
      created_at INTEGER NOT NULL,
      last_active INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL,
      owner TEXT NOT NULL,
      type TEXT NOT NULL,
      registered TEXT NOT NULL,
      last_active TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS access_matrix (
      sort_order INTEGER NOT NULL,
      menu_id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      ui TEXT NOT NULL,
      roles_json TEXT NOT NULL,
      perms_json TEXT NOT NULL,
      perm_options_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS jobs (
      job_code TEXT PRIMARY KEY,
      buyer TEXT NOT NULL,
      sub_brand TEXT,
      style TEXT NOT NULL,
      season TEXT,
      buyer_pos_json TEXT NOT NULL DEFAULT '[]',
      bom_required_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pos (
      po_number TEXT PRIMARY KEY,
      job_code TEXT,
      vpo_number TEXT,
      buyer_po TEXT,
      buyer TEXT NOT NULL,
      supplier TEXT NOT NULL,
      style TEXT NOT NULL,
      color TEXT NOT NULL,
      label_type TEXT NOT NULL,
      market TEXT NOT NULL,
      garment_part TEXT DEFAULT 'ALL',
      wave TEXT DEFAULT 'Wave 1',
      has_barcode INTEGER NOT NULL DEFAULT 1,
      claim_window_days INTEGER NOT NULL DEFAULT 7,
      active_revision TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS po_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      po_number TEXT NOT NULL,
      upc TEXT NOT NULL,
      master_upc TEXT,
      case_upc TEXT,
      upc_status TEXT NOT NULL DEFAULT 'VALID',
      size TEXT NOT NULL,
      color TEXT NOT NULL,
      label_type TEXT NOT NULL,
      qty INTEGER NOT NULL,
      garment_qty INTEGER,
      ordered_qty INTEGER,
      carton_no TEXT
    );

    CREATE TABLE IF NOT EXISTS packing_lists (
      id TEXT PRIMARY KEY,
      po_number TEXT NOT NULL,
      job_code TEXT,
      dn_number TEXT,
      supplier TEXT,
      received_date TEXT NOT NULL,
      claim_deadline TEXT,
      file_name TEXT,
      file_hash TEXT,
      items_json TEXT NOT NULL DEFAULT '[]',
      total_qty INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS po_revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      po_number TEXT NOT NULL,
      rev TEXT NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL,
      by_user TEXT NOT NULL,
      file_name TEXT,
      file_hash TEXT,
      diff_json TEXT,
      items_json TEXT,
      validation_json TEXT
    );

    CREATE TABLE IF NOT EXISTS sample_requests (
      id TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL DEFAULT 0,
      buyer TEXT NOT NULL,
      style TEXT NOT NULL,
      color TEXT NOT NULL,
      size TEXT NOT NULL,
      qty INTEGER NOT NULL,
      required_labels_json TEXT NOT NULL,
      ship_date TEXT NOT NULL,
      status TEXT NOT NULL,
      source TEXT,
      created_by TEXT NOT NULL,
      bag_code TEXT,
      decision TEXT,
      decision_note TEXT,
      held_since TEXT,
      history_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS receipts (
      id TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL DEFAULT 0,
      po_number TEXT NOT NULL,
      supplier TEXT NOT NULL,
      style TEXT NOT NULL,
      date TEXT NOT NULL,
      decision TEXT NOT NULL,
      officer TEXT NOT NULL,
      samples INTEGER NOT NULL,
      failed INTEGER NOT NULL,
      revision TEXT,
      held_since TEXT,
      proposal TEXT,
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS evidence_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      po_number TEXT NOT NULL,
      upc TEXT NOT NULL,
      box INTEGER,
      user_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      user_name TEXT NOT NULL,
      action TEXT NOT NULL,
      object TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sr_piece_checks (
      sr_id TEXT NOT NULL,
      piece_no INTEGER NOT NULL,
      label_name TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'BARCODE',
      upc TEXT,
      manual INTEGER NOT NULL DEFAULT 0,
      visual_ok INTEGER NOT NULL DEFAULT 0,
      photo_ok INTEGER NOT NULL DEFAULT 0,
      photo_path TEXT,
      thumb_url TEXT,
      size_note TEXT,
      source TEXT,
      inspector_name TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (sr_id, piece_no, label_name)
    );

    CREATE TABLE IF NOT EXISTS sr_replacements (
      id TEXT PRIMARY KEY,
      sr_id TEXT NOT NULL,
      requested_by TEXT NOT NULL,
      requested_at TEXT NOT NULL,
      qty_replace INTEGER NOT NULL,
      labels_json TEXT NOT NULL,
      reason TEXT NOT NULL,
      notes TEXT,
      defect_photo_path TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Diminta',
      issued_by TEXT,
      issued_at TEXT,
      verified_scans_json TEXT,
      received_by TEXT,
      received_at TEXT,
      rejected_reason TEXT
    );

    CREATE TABLE IF NOT EXISTS warehouse_scan_events (
      id TEXT PRIMARY KEY,
      po_number TEXT NOT NULL,
      box_no INTEGER NOT NULL DEFAULT 1,
      target_color TEXT,
      pl_id TEXT,
      upc TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'BARCODE',
      ok INTEGER NOT NULL DEFAULT 1,
      checks_json TEXT NOT NULL DEFAULT '[]',
      item_json TEXT,
      officer_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS production_orders (
      id TEXT PRIMARY KEY,
      job_code TEXT NOT NULL,
      buyer TEXT NOT NULL,
      style TEXT NOT NULL,
      approved_sr_id TEXT,
      override_note TEXT,
      status TEXT NOT NULL DEFAULT 'Berjalan',
      target_qty INTEGER NOT NULL DEFAULT 0,
      started_by TEXT NOT NULL,
      started_at TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS label_issuances (
      id TEXT PRIMARY KEY,
      prod_id TEXT NOT NULL,
      job_code TEXT NOT NULL,
      po_number TEXT NOT NULL,
      line_name TEXT NOT NULL,
      issue_type TEXT NOT NULL DEFAULT 'BULK_ISSUE',
      color TEXT NOT NULL,
      size TEXT NOT NULL,
      qty INTEGER NOT NULL,
      scanned_upc TEXT,
      verified_ok INTEGER NOT NULL DEFAULT 1,
      reason TEXT,
      issued_by TEXT NOT NULL,
      received_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS qc_scan_events (
      id TEXT PRIMARY KEY,
      prod_id TEXT NOT NULL,
      job_code TEXT NOT NULL,
      buyer TEXT NOT NULL,
      style TEXT NOT NULL,
      station TEXT NOT NULL,
      line_name TEXT NOT NULL,
      carton_no TEXT,
      po_number TEXT,
      scanned_code TEXT,
      matched_color TEXT,
      matched_size TEXT,
      expected_color TEXT,
      expected_size TEXT,
      result TEXT NOT NULL,
      fail_reason TEXT,
      photo_path TEXT,
      operator_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS production_targets (
      id TEXT PRIMARY KEY,
      prod_id TEXT NOT NULL,
      job_code TEXT NOT NULL,
      color TEXT NOT NULL,
      size TEXT NOT NULL,
      buyer_po_qty INTEGER NOT NULL DEFAULT 0,
      sewing_target_qty INTEGER NOT NULL DEFAULT 0,
      pcs_per_carton INTEGER NOT NULL DEFAULT 24,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(prod_id, color, size)
    );

    CREATE TABLE IF NOT EXISTS production_outputs (
      id TEXT PRIMARY KEY,
      prod_id TEXT NOT NULL,
      job_code TEXT NOT NULL,
      work_date TEXT NOT NULL,
      line_name TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT 'SEWING',
      color TEXT NOT NULL,
      size TEXT NOT NULL,
      qty_good INTEGER NOT NULL DEFAULT 0,
      qty_reject INTEGER NOT NULL DEFAULT 0,
      note TEXT,
      recorded_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS export_cartons (
      id TEXT PRIMARY KEY,
      prod_id TEXT NOT NULL,
      job_code TEXT NOT NULL,
      carton_no TEXT NOT NULL,
      carton_count INTEGER NOT NULL DEFAULT 1,
      packing_type TEXT NOT NULL DEFAULT 'SOLID',
      items_json TEXT NOT NULL DEFAULT '[]',
      total_pcs INTEGER NOT NULL DEFAULT 0,
      gross_weight REAL NOT NULL DEFAULT 0,
      net_weight REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Dipacking',
      packed_by TEXT NOT NULL,
      verified_by TEXT DEFAULT '',
      verified_at TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);

  function ensureColumn(table, col, colDef) {
    const cols = db.prepare('PRAGMA table_info(' + table + ')').all();
    if (!cols.some((c) => c.name === col)) {
      db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + col + ' ' + colDef);
    }
  }
  ensureColumn('pos', 'job_code', 'TEXT');
  ensureColumn('pos', 'vpo_number', 'TEXT');
  ensureColumn('pos', 'buyer_po', 'TEXT');
  ensureColumn('pos', 'garment_part', "TEXT DEFAULT 'ALL'");
  ensureColumn('pos', 'wave', "TEXT DEFAULT 'Wave 1'");
  ensureColumn('pos', 'has_barcode', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('pos', 'claim_window_days', 'INTEGER NOT NULL DEFAULT 7');
  ensureColumn('po_items', 'master_upc', 'TEXT');
  ensureColumn('po_items', 'case_upc', 'TEXT');
  ensureColumn('po_items', 'upc_status', "TEXT NOT NULL DEFAULT 'VALID'");
  ensureColumn('po_items', 'garment_qty', 'INTEGER');
  ensureColumn('po_items', 'ordered_qty', 'INTEGER');
  ensureColumn('po_items', 'carton_no', 'TEXT');
  ensureColumn('sample_requests', 'shipment_json', 'TEXT');
  ensureColumn('sample_requests', 'meta_json', 'TEXT');
  ensureColumn('sample_requests', 'version', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('production_orders', 'buyer_po', "TEXT DEFAULT ''");
  ensureColumn('production_orders', 'etd_date', "TEXT DEFAULT ''");
  ensureColumn('production_orders', 'destination', "TEXT DEFAULT ''");
  ensureColumn('production_orders', 'tolerance_pct', 'REAL NOT NULL DEFAULT 3');
  ensureColumn('production_orders', 'sewing_buffer_pct', 'REAL NOT NULL DEFAULT 2');
  ensureColumn('production_orders', 'packing_mode', "TEXT NOT NULL DEFAULT 'SOLID'");
  ensureColumn('production_orders', 'pcs_per_carton', 'INTEGER NOT NULL DEFAULT 24');
  ensureColumn('production_orders', 'plan_note', "TEXT DEFAULT ''");

  function defaultClaimDays(supplier) {
    const s = String(supplier || '').toLowerCase();
    if (s.includes('r-pac') || s.includes('rpac')) return 3;
    if (s.includes('nexgen') || s.includes('trimco')) return 5;
    return 7;
  }

  function addDaysIso(dateStr, days) {
    const d = new Date(dateStr || todayStr());
    if (isNaN(d.getTime())) return todayStr();
    return new Date(d.getTime() + (Number(days) || 0) * 86400000).toISOString().slice(0, 10);
  }

  function cleanupDummyDataKeepUsers() {
    db.exec(`
      DELETE FROM pos WHERE po_number IN ('JF-884920', '19162854');
      DELETE FROM po_items WHERE po_number IN ('JF-884920', '19162854');
      DELETE FROM po_revisions WHERE po_number IN ('JF-884920', '19162854');
      DELETE FROM sample_requests WHERE id IN ('SR-2026-0041', 'SR-2026-0038', 'SR-2026-0029');
      DELETE FROM receipts WHERE id IN ('RCV-1021', 'RCV-1019', 'RCV-1012');
      DELETE FROM devices WHERE id IN ('DEV-01', 'DEV-02', 'DEV-03');
      DELETE FROM access_matrix WHERE menu_id = 'docs';
      DELETE FROM audit_logs WHERE user_name IN ('Rina Marketing', 'Budi Santoso', 'Agus Purchasing', 'Sari Wulandari', 'Dewi QC')
         OR object IN ('SR-2026-0041', 'RCV-1021', 'RCV-1019', 'PO 19162854', 'PO JF-884920');
    `);
    try {
      const f1 = path.join(SAMPLES_DIR, 'OrderForm_JF-884920_R2.xlsx');
      const f2 = path.join(SAMPLES_DIR, 'LayoutApproval_JF-884920_R2.pdf');
      if (fs.existsSync(f1)) fs.unlinkSync(f1);
      if (fs.existsSync(f2)) fs.unlinkSync(f2);
    } catch (e) {}
  }

  function seedIfEmpty() {
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM users').get();
    if (!countRow || countRow.cnt === 0) {
      seedDatabase();
      return;
    }
    const hasDamzaja = db.prepare("SELECT username FROM users WHERE username = 'damzaja'").get();
    if (!hasDamzaja) {
      db.exec("DELETE FROM users WHERE username IN ('budi', 'sari', 'rina', 'agus', 'dewi', 'admin')");
      const pw = hashPassword('kaleng232432');
      db.prepare(
        'INSERT INTO users (username, name, role, password_hash, salt, disabled, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
      ).run('damzaja', 'Damzaja (Administrator)', 'admin', pw.hash, pw.salt, nowStr());
    }
    cleanupDummyDataKeepUsers();
    ensureDefaultMenuEntries();
    cleanupExpiredSessions();
  }

  function cleanupExpiredSessions() {
    try {
      const setRow = db.prepare('SELECT value_json FROM settings WHERE key = ?').get('main');
      const settings = Object.assign({}, D.SETTINGS, setRow ? JSON.parse(setRow.value_json) : {});
      const maxIdleMs = Math.max(5, Number(settings.sessionMinutes) || 30) * 60000;
      const cutoff = Date.now() - maxIdleMs;
      db.prepare('DELETE FROM sessions WHERE last_active < ?').run(cutoff);
    } catch (e) {}
  }

  function ensureDefaultMenuEntries() {
    const existingMap = {};
    db.prepare('SELECT menu_id, roles_json, perms_json, perm_options_json FROM access_matrix').all().forEach((r) => {
      existingMap[r.menu_id] = r;
    });
    const insMat = db.prepare(
      'INSERT OR IGNORE INTO access_matrix (sort_order, menu_id, label, ui, roles_json, perms_json, perm_options_json) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const updMat = db.prepare(
      'UPDATE access_matrix SET label = ?, roles_json = ?, perms_json = ?, perm_options_json = ? WHERE menu_id = ?'
    );
    D.MENU.forEach((m, idx) => {
      if (!existingMap[m.id]) {
        insMat.run(
          idx,
          m.id,
          m.label,
          m.ui,
          JSON.stringify(m.roles || []),
          JSON.stringify(m.perms || {}),
          JSON.stringify(m.permOptions || [])
        );
        return;
      }
      // Migrasi otomatis role baru ('produksi', 'packing') dan permOptions terbaru pada DB eksisting tanpa menghapus kustomisasi role lain
      const row = existingMap[m.id];
      const curRoles = JSON.parse(row.roles_json || '[]');
      const curPerms = JSON.parse(row.perms_json || '{}');
      let changed = false;
      ['produksi', 'packing'].forEach((newRole) => {
        if ((m.roles || []).includes(newRole) && !curRoles.includes(newRole) && curPerms[newRole] === undefined) {
          curRoles.push(newRole);
          if (m.perms && m.perms[newRole]) curPerms[newRole] = m.perms[newRole];
          changed = true;
        }
      });
      const nextOptsJson = JSON.stringify(m.permOptions || []);
      if (row.perm_options_json !== nextOptsJson) changed = true;
      if (changed) {
        updMat.run(m.label, JSON.stringify(curRoles), JSON.stringify(curPerms), nextOptsJson, m.id);
      }
    });
  }

  function seedDatabase() {
    db.exec(`
      DELETE FROM devices;
      DELETE FROM access_matrix;
      DELETE FROM settings;
      DELETE FROM jobs;
      DELETE FROM packing_lists;
      DELETE FROM pos;
      DELETE FROM po_items;
      DELETE FROM po_revisions;
      DELETE FROM sample_requests;
      DELETE FROM sr_piece_checks;
      DELETE FROM sr_replacements;
      DELETE FROM warehouse_scan_events;
      DELETE FROM production_orders;
      DELETE FROM production_targets;
      DELETE FROM production_outputs;
      DELETE FROM export_cartons;
      DELETE FROM label_issuances;
      DELETE FROM qc_scan_events;
      DELETE FROM receipts;
      DELETE FROM audit_logs;
    `);

    const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get();
    if (!userCount || userCount.cnt === 0) {
      const insUser = db.prepare(
        'INSERT INTO users (username, name, role, password_hash, salt, disabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
      D.USERS.forEach((u) => {
        const pw = hashPassword(u.password || 'kaleng232432');
        insUser.run(u.username, u.name, u.role, pw.hash, pw.salt, u.disabled ? 1 : 0, nowStr());
      });
    }

    const insMat = db.prepare(
      'INSERT INTO access_matrix (sort_order, menu_id, label, ui, roles_json, perms_json, perm_options_json) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    D.MENU.forEach((m, idx) => {
      insMat.run(
        idx,
        m.id,
        m.label,
        m.ui,
        JSON.stringify(m.roles || []),
        JSON.stringify(m.perms || {}),
        JSON.stringify(m.permOptions || [])
      );
    });

    db.prepare('INSERT INTO settings (key, value_json) VALUES (?, ?)').run('main', JSON.stringify(D.SETTINGS));
    cleanupDummyDataKeepUsers();
  }

  function logAudit(userName, action, object) {
    db.prepare('INSERT INTO audit_logs (at, user_name, action, object) VALUES (?, ?, ?, ?)').run(
      nowStr(),
      userName || 'Sistem',
      action,
      object
    );
  }

  function buildMasterList(posList) {
    const master = [];
    posList.forEach((po) => {
      po.items.forEach((i) => {
        if (!i.upc && !i.masterUpc && !i.caseUpc) return;
        master.push({
          upc: i.upc || i.masterUpc || i.caseUpc || '',
          masterUpc: i.masterUpc || null,
          caseUpc: i.caseUpc || null,
          upcStatus: i.upcStatus || 'VALID',
          style: po.style,
          color: i.color || po.color,
          size: i.size,
          labelType: i.labelType || po.labelType,
          poNumber: po.poNumber,
          jobCode: po.jobCode || null,
          revision: po.activeRevision
        });
      });
    });
    // Tambahkan item negatif standar untuk uji V-04 (salah warna) & M-06 (revisi lama)
    master.push({ upc: '063938209990', style: 'S7WR079911', color: 'BRIGHT WHITE', size: 'XL', poNumber: 'JF-884921', revision: 'R1' });
    master.push({ upc: '195862000012', style: '1W923110', color: 'IVY', size: 'PRE', poNumber: '19162854', revision: 'R1' });
    return master;
  }

  function getStateSnapshot(sessionToken, deviceToken) {
    cleanupDummyDataKeepUsers();
    const users = db
      .prepare('SELECT username, name, role, disabled FROM users ORDER BY rowid ASC')
      .all()
      .map((u) => ({ username: u.username, name: u.name, role: u.role, disabled: !!u.disabled }));

    const devices = db
      .prepare('SELECT id, token, owner, type, registered, last_active, active FROM devices ORDER BY id ASC')
      .all()
      .map((d) => ({
        id: d.id,
        token: d.token,
        owner: d.owner,
        type: d.type,
        registered: d.registered,
        lastActive: d.last_active,
        active: !!d.active
      }));

    const menu = db
      .prepare('SELECT menu_id, label, ui, roles_json, perms_json, perm_options_json FROM access_matrix ORDER BY sort_order ASC')
      .all()
      .map((m) => ({
        id: m.menu_id,
        label: m.label,
        ui: m.ui,
        roles: JSON.parse(m.roles_json || '[]'),
        perms: JSON.parse(m.perms_json || '{}'),
        permOptions: JSON.parse(m.perm_options_json || '[]')
      }));

    const setRow = db.prepare('SELECT value_json FROM settings WHERE key = ?').get('main');
    const settings = Object.assign({}, D.SETTINGS, setRow ? JSON.parse(setRow.value_json) : {});

    const jobRows = db.prepare('SELECT * FROM jobs ORDER BY rowid ASC').all();
    const jobs = jobRows.map((j) => ({
      jobCode: j.job_code,
      buyer: j.buyer,
      subBrand: j.sub_brand || 'Regular',
      style: j.style,
      season: j.season || '',
      buyerPos: JSON.parse(j.buyer_pos_json || '[]'),
      bomRequired: JSON.parse(j.bom_required_json || '[]'),
      createdAt: j.created_at
    }));

    const plRows = db.prepare('SELECT * FROM packing_lists ORDER BY rowid DESC').all();
    const packingLists = plRows.map((pl) => ({
      id: pl.id,
      poNumber: pl.po_number,
      jobCode: pl.job_code || null,
      dnNumber: pl.dn_number || '',
      supplier: pl.supplier || '',
      receivedDate: pl.received_date,
      claimDeadline: pl.claim_deadline || '',
      fileName: pl.file_name || '',
      fileHash: pl.file_hash || '',
      items: JSON.parse(pl.items_json || '[]'),
      totalQty: pl.total_qty || 0,
      createdAt: pl.created_at
    }));

    const poRows = db.prepare('SELECT * FROM pos ORDER BY rowid ASC').all();
    const pos = poRows.map((p) => {
      const items = db
        .prepare('SELECT upc, master_upc AS masterUpc, case_upc AS caseUpc, upc_status AS upcStatus, size, color, label_type AS labelType, qty, garment_qty AS garmentQty, ordered_qty AS orderedQty, carton_no AS cartonNo FROM po_items WHERE po_number = ? ORDER BY id ASC')
        .all(p.po_number);
      const revisions = db
        .prepare('SELECT rev, date, status, by_user AS by, file_name AS file, file_hash AS fileHash, diff_json, items_json, validation_json FROM po_revisions WHERE po_number = ? ORDER BY id ASC')
        .all(p.po_number)
        .map((rv) => ({
          rev: rv.rev,
          date: rv.date,
          status: rv.status,
          by: rv.by,
          file: rv.file,
          fileHash: rv.fileHash,
          diff: JSON.parse(rv.diff_json || '[]'),
          items: rv.status === 'Menunggu aktivasi' ? JSON.parse(rv.items_json || '[]') : [],
          validation: JSON.parse(rv.validation_json || '{}')
        }));
      const pls = packingLists.filter((pl) => pl.poNumber === p.po_number);
      return {
        poNumber: p.po_number,
        jobCode: p.job_code || null,
        vpoNumber: p.vpo_number || p.po_number,
        buyerPo: p.buyer_po || '',
        buyer: p.buyer,
        supplier: p.supplier,
        style: p.style,
        color: p.color,
        labelType: p.label_type,
        market: p.market,
        garmentPart: p.garment_part || 'ALL',
        wave: p.wave || 'Wave 1',
        hasBarcode: p.has_barcode === undefined || p.has_barcode === null ? R.isBarcodeLabelType(p.label_type, undefined, p.buyer) : !!p.has_barcode,
        claimWindowDays: p.claim_window_days || defaultClaimDays(p.supplier),
        activeRevision: p.active_revision,
        items: items,
        revisions: revisions,
        packingLists: pls
      };
    });

    const srs = db
      .prepare('SELECT * FROM sample_requests ORDER BY sort_order ASC, rowid DESC')
      .all()
      .map((s) => {
        const meta = s.meta_json ? JSON.parse(s.meta_json) : {};
        return {
          id: s.id,
          jobCode: meta.jobCode || '',
          buyer: s.buyer,
          style: s.style,
          color: s.color,
          size: s.size,
          qty: s.qty,
          requiredLabels: JSON.parse(s.required_labels_json || '[]'),
          shipDate: s.ship_date,
          status: s.status,
          source: s.source,
          createdBy: s.created_by,
          bagCode: s.bag_code,
          decision: s.decision,
          decisionNote: s.decision_note,
          heldSince: s.held_since,
          version: Number(s.version) || 1,
          sampleType: meta.sampleType || 'Pre-Production (PP Sample)',
          submissionRound: Number(meta.submissionRound) || 1,
          destination: meta.destination || '',
          packMethod: meta.packMethod || '',
          season: meta.season || '',
          attnBuyer: meta.attnBuyer || '',
          notes: meta.notes || '',
          refDocs: Array.isArray(meta.refDocs) ? meta.refDocs : [],
          buyerFeedback: meta.buyerFeedback || null,
          shipment: s.shipment_json ? JSON.parse(s.shipment_json) : null,
          history: JSON.parse(s.history_json || '[]')
        };
      });

    const srPieceChecks = db
      .prepare('SELECT * FROM sr_piece_checks ORDER BY sr_id ASC, piece_no ASC')
      .all()
      .map((r) => ({
        srId: r.sr_id,
        pieceNo: r.piece_no,
        labelName: r.label_name,
        mode: r.mode,
        upc: r.upc || '',
        manual: !!r.manual,
        visualOk: !!r.visual_ok,
        photoOk: !!r.photo_ok,
        photoPath: r.photo_path || '',
        thumbUrl: r.thumb_url || '',
        sizeNote: r.size_note || '',
        source: r.source || 'kamera',
        inspectorName: r.inspector_name,
        updatedAt: r.updated_at
      }));

    const srReplacements = db
      .prepare('SELECT * FROM sr_replacements ORDER BY rowid DESC')
      .all()
      .map((r) => ({
        id: r.id,
        srId: r.sr_id,
        requestedBy: r.requested_by,
        requestedAt: r.requested_at,
        qtyReplace: r.qty_replace,
        labels: JSON.parse(r.labels_json || '[]'),
        reason: r.reason,
        notes: r.notes || '',
        defectPhotoPath: r.defect_photo_path || '',
        status: r.status,
        issuedBy: r.issued_by || '',
        issuedAt: r.issued_at || '',
        verifiedScans: r.verified_scans_json ? JSON.parse(r.verified_scans_json) : {},
        receivedBy: r.received_by || '',
        receivedAt: r.received_at || '',
        rejectedReason: r.rejected_reason || ''
      }));

    const warehouseScans = db
      .prepare('SELECT * FROM warehouse_scan_events ORDER BY rowid DESC LIMIT 500')
      .all()
      .map((w) => ({
        id: w.id,
        poNumber: w.po_number,
        box: w.box_no,
        targetColor: w.target_color || '',
        plId: w.pl_id || '',
        upc: w.upc,
        mode: w.mode,
        ok: !!w.ok,
        checks: JSON.parse(w.checks_json || '[]'),
        item: w.item_json ? JSON.parse(w.item_json) : null,
        officer: w.officer_name,
        at: w.created_at
      }));

    const productionOrders = db
      .prepare('SELECT * FROM production_orders ORDER BY rowid DESC')
      .all()
      .map((po) => ({
        id: po.id,
        jobCode: po.job_code,
        buyer: po.buyer,
        style: po.style,
        approvedSrId: po.approved_sr_id || '',
        overrideNote: po.override_note || '',
        status: po.status,
        targetQty: po.target_qty || 0,
        buyerPo: po.buyer_po || '',
        etdDate: po.etd_date || '',
        destination: po.destination || '',
        tolerancePct: po.tolerance_pct !== undefined && po.tolerance_pct !== null ? Number(po.tolerance_pct) : 3,
        sewingBufferPct: po.sewing_buffer_pct !== undefined && po.sewing_buffer_pct !== null ? Number(po.sewing_buffer_pct) : 2,
        packingMode: po.packing_mode || 'SOLID',
        pcsPerCarton: Number(po.pcs_per_carton) || 24,
        planNote: po.plan_note || '',
        startedBy: po.started_by,
        startedAt: po.started_at,
        version: Number(po.version) || 1
      }));

    const productionTargets = db
      .prepare('SELECT * FROM production_targets ORDER BY rowid ASC')
      .all()
      .map((t) => ({
        id: t.id,
        prodId: t.prod_id,
        jobCode: t.job_code,
        color: t.color,
        size: t.size,
        buyerPoQty: Number(t.buyer_po_qty) || 0,
        sewingTargetQty: Number(t.sewing_target_qty) || 0,
        pcsPerCarton: Number(t.pcs_per_carton) || 24,
        updatedBy: t.updated_by || '',
        updatedAt: t.updated_at || ''
      }));

    const productionOutputs = db
      .prepare(`
        SELECT * FROM production_outputs
        WHERE prod_id IN (SELECT id FROM production_orders WHERE status != 'Tutup / Ekspor')
        UNION
        SELECT * FROM (SELECT * FROM production_outputs ORDER BY rowid DESC LIMIT 1000)
        ORDER BY created_at DESC, id DESC
      `)
      .all()
      .map((o) => ({
        id: o.id,
        prodId: o.prod_id,
        jobCode: o.job_code,
        workDate: o.work_date,
        lineName: o.line_name,
        stage: o.stage || 'SEWING',
        color: o.color,
        size: o.size,
        qtyGood: Number(o.qty_good) || 0,
        qtyReject: Number(o.qty_reject) || 0,
        note: o.note || '',
        recordedBy: o.recorded_by || '',
        createdAt: o.created_at
      }));

    const exportCartons = db
      .prepare(`
        SELECT * FROM export_cartons
        WHERE prod_id IN (SELECT id FROM production_orders WHERE status != 'Tutup / Ekspor')
        UNION
        SELECT * FROM (SELECT * FROM export_cartons ORDER BY rowid DESC LIMIT 1000)
        ORDER BY created_at DESC, id DESC
      `)
      .all()
      .map((c) => ({
        id: c.id,
        prodId: c.prod_id,
        jobCode: c.job_code,
        cartonNo: c.carton_no,
        cartonCount: Number(c.carton_count) || 1,
        packingType: c.packing_type || 'SOLID',
        items: JSON.parse(c.items_json || '[]'),
        totalPcs: Number(c.total_pcs) || 0,
        grossWeight: Number(c.gross_weight) || 0,
        netWeight: Number(c.net_weight) || 0,
        status: c.status || 'Dipacking',
        packedBy: c.packed_by || '',
        verifiedBy: c.verified_by || '',
        verifiedAt: c.verified_at || '',
        note: c.note || '',
        createdAt: c.created_at
      }));

    const labelIssuances = db
      .prepare(`
        SELECT * FROM label_issuances
        WHERE prod_id IN (SELECT id FROM production_orders WHERE status != 'Tutup / Ekspor')
        UNION
        SELECT * FROM (SELECT * FROM label_issuances ORDER BY rowid DESC LIMIT 500)
        ORDER BY created_at DESC, id DESC
      `)
      .all()
      .map((li) => ({
        id: li.id,
        prodId: li.prod_id,
        jobCode: li.job_code,
        poNumber: li.po_number,
        lineName: li.line_name,
        issueType: li.issue_type,
        color: li.color,
        size: li.size,
        qty: li.qty,
        scannedUpc: li.scanned_upc || '',
        verifiedOk: !!li.verified_ok,
        reason: li.reason || '',
        issuedBy: li.issued_by,
        receivedBy: li.received_by || '',
        createdAt: li.created_at
      }));

    const qcScans = db
      .prepare('SELECT * FROM qc_scan_events ORDER BY rowid DESC LIMIT 1000')
      .all()
      .map((q) => ({
        id: q.id,
        prodId: q.prod_id,
        jobCode: q.job_code,
        buyer: q.buyer,
        style: q.style,
        station: q.station,
        lineName: q.line_name,
        cartonNo: q.carton_no || '',
        poNumber: q.po_number || '',
        scannedCode: q.scanned_code || '',
        matchedColor: q.matched_color || '',
        matchedSize: q.matched_size || '',
        expectedColor: q.expected_color || '',
        expectedSize: q.expected_size || '',
        result: q.result,
        failReason: q.fail_reason || '',
        photoPath: q.photo_path || '',
        operatorName: q.operator_name,
        createdAt: q.created_at
      }));

    const receipts = db
      .prepare('SELECT * FROM receipts ORDER BY sort_order ASC, rowid DESC')
      .all()
      .map((r) => ({
        id: r.id,
        poNumber: r.po_number,
        supplier: r.supplier,
        style: r.style,
        date: r.date,
        decision: r.decision,
        officer: r.officer,
        samples: r.samples,
        failed: r.failed,
        revision: r.revision,
        heldSince: r.held_since,
        proposal: r.proposal,
        note: r.note
      }));

    const audit = db
      .prepare('SELECT at, user_name AS user, action, object FROM audit_logs ORDER BY id DESC LIMIT 100')
      .all();

    let activeUser = null;
    if (sessionToken) {
      const sess = db.prepare('SELECT * FROM sessions WHERE token = ?').get(sessionToken);
      if (sess) {
        const idleMin = (Date.now() - sess.last_active) / 60000;
        if (idleMin < (settings.sessionMinutes || 30)) {
          const u = users.find((x) => x.username === sess.username && !x.disabled);
          if (u) {
            const devCheck = R.checkDeviceAccess(devices, deviceToken || sess.device_token, u.role);
            if (devCheck.allowed) {
              activeUser = u;
              db.prepare('UPDATE sessions SET last_active = ? WHERE token = ?').run(Date.now(), sessionToken);
            }
          }
        } else {
          db.prepare('DELETE FROM sessions WHERE token = ?').run(sessionToken);
        }
      }
    }

    return {
      user: activeUser,
      users: users,
      devices: devices,
      menu: menu,
      settings: settings,
      jobs: jobs,
      pos: pos,
      packingLists: packingLists,
      master: buildMasterList(pos),
      srs: srs,
      srPieceChecks: srPieceChecks,
      srReplacements: srReplacements,
      warehouseScans: warehouseScans,
      productionOrders: productionOrders,
      productionTargets: productionTargets,
      productionOutputs: productionOutputs,
      exportCartons: exportCartons,
      labelIssuances: labelIssuances,
      qcScans: qcScans,
      receipts: receipts,
      audit: audit
    };
  }

  function loginUser({ username, password, deviceToken }) {
    const uname = String(username || '').trim().toLowerCase();
    const row = db.prepare('SELECT * FROM users WHERE username = ?').get(uname);
    if (!row) return { ok: false, error: 'Nama pengguna atau kata sandi salah' };
    if (row.disabled) return { ok: false, error: 'Akses pengguna ini telah dicabut oleh Admin' };

    if (!verifyPassword(password, row.salt, row.password_hash)) {
      return { ok: false, error: 'Nama pengguna atau kata sandi salah' };
    }

    const devices = getStateSnapshot().devices;
    const devCheck = R.checkDeviceAccess(devices, deviceToken, row.role);
    if (!devCheck.allowed) {
      return { ok: false, error: devCheck.reason };
    }

    if (devCheck.device) {
      db.prepare('UPDATE devices SET last_active = ? WHERE id = ?').run(nowStr(), devCheck.device.id);
    }

    // Bersihkan sesi kedaluwarsa & sesi lama duplikat pada perangkat yang sama agar tabel sessions tetap ramping
    cleanupExpiredSessions();
    if (deviceToken) {
      db.prepare('DELETE FROM sessions WHERE username = ? AND device_token = ?').run(row.username, deviceToken);
    }

    const token = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT INTO sessions (token, username, device_token, created_at, last_active) VALUES (?, ?, ?, ?, ?)').run(
      token,
      row.username,
      deviceToken || null,
      Date.now(),
      Date.now()
    );

    logAudit(row.name, 'Login (Server)', row.username + (devCheck.device ? ' · ' + devCheck.device.id : ''));
    return {
      ok: true,
      sessionToken: token,
      user: { username: row.username, name: row.name, role: row.role, disabled: !!row.disabled }
    };
  }

  function logoutSession(sessionToken, userName) {
    if (sessionToken) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(sessionToken);
    }
    if (userName) logAudit(userName, 'Logout (Server)', userName);
  }

  function getSessionUser(sessionToken, deviceToken) {
    if (!sessionToken) return null;
    const sRow = db.prepare('SELECT * FROM sessions WHERE token = ?').get(sessionToken);
    if (!sRow) return null;
    const setRow = db.prepare('SELECT value_json FROM settings WHERE key = ?').get('main');
    const settings = Object.assign({}, D.SETTINGS, setRow ? JSON.parse(setRow.value_json) : {});
    const maxIdleMin = Math.max(5, Number(settings.sessionMinutes) || 30);
    const idleMin = (Date.now() - Number(sRow.last_active || 0)) / 60000;
    if (idleMin >= maxIdleMin) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(sessionToken);
      return null;
    }
    const uRow = db.prepare('SELECT username, name, role, disabled FROM users WHERE username = ?').get(sRow.username);
    if (!uRow || uRow.disabled) return null;
    const devices = db
      .prepare('SELECT id, token, owner, type, registered, last_active AS lastActive, active FROM devices')
      .all()
      .map((d) => Object.assign({}, d, { active: !!d.active }));
    const devCheck = R.checkDeviceAccess(devices, deviceToken || sRow.device_token, uRow.role);
    if (!devCheck.allowed) return null;
    db.prepare('UPDATE sessions SET last_active = ? WHERE token = ?').run(Date.now(), sessionToken);
    return { username: uRow.username, name: uRow.name, role: uRow.role, disabled: false };
  }

  function syncFromClient(payload, sessionToken, deviceToken) {
    if (!payload || typeof payload !== 'object') return;
    const caller = sessionToken ? getSessionUser(sessionToken, deviceToken) : null;
    const isAdminOrInternal = !sessionToken || (caller && caller.role === 'admin');
    const canManagePo = !sessionToken || !caller || ['admin', 'marketing', 'purchasing'].includes(caller.role);
    const canManageReceipts = !sessionToken || !caller || ['admin', 'gudang', 'sample', 'marketing', 'qc'].includes(caller.role);

    db.exec('BEGIN');
    try {
      if (isAdminOrInternal && Array.isArray(payload.users) && payload.users.length) {
        const existing = {};
        db.prepare('SELECT username, password_hash, salt, created_at FROM users')
          .all()
          .forEach((r) => {
            existing[r.username] = r;
          });
        const insU = db.prepare(
          'INSERT OR REPLACE INTO users (username, name, role, password_hash, salt, disabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        payload.users.forEach((u) => {
          if (!u || !u.username) return;
          const prev = existing[u.username];
          let hash = prev ? prev.password_hash : '';
          let salt = prev ? prev.salt : '';
          if (u.password || !prev) {
            const pw = hashPassword(u.password || '123456');
            hash = pw.hash;
            salt = pw.salt;
          }
          insU.run(u.username, u.name, u.role, hash, salt, u.disabled ? 1 : 0, prev ? prev.created_at : nowStr());
        });
      }

      if (isAdminOrInternal && Array.isArray(payload.devices) && payload.devices.length) {
        const insD = db.prepare(
          'INSERT OR REPLACE INTO devices (id, token, owner, type, registered, last_active, active) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        payload.devices.forEach((d) => {
          if (!d || !d.id) return;
          insD.run(d.id, d.token || '', d.owner, d.type, d.registered || todayStr(), d.lastActive || nowStr(), d.active ? 1 : 0);
        });
      }

      if (isAdminOrInternal && Array.isArray(payload.menu) && payload.menu.length) {
        db.exec('DELETE FROM access_matrix');
        const insM = db.prepare(
          'INSERT INTO access_matrix (sort_order, menu_id, label, ui, roles_json, perms_json, perm_options_json) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        payload.menu.forEach((m, idx) => {
          insM.run(
            idx,
            m.id,
            m.label,
            m.ui,
            JSON.stringify(m.roles || []),
            JSON.stringify(m.perms || {}),
            JSON.stringify(m.permOptions || [])
          );
        });
      }

      if (isAdminOrInternal && payload.settings && typeof payload.settings === 'object') {
        db.prepare('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)').run('main', JSON.stringify(payload.settings));
      }

      if (canManagePo && Array.isArray(payload.jobs) && payload.jobs.length) {
        const insJob = db.prepare(
          'INSERT OR REPLACE INTO jobs (job_code, buyer, sub_brand, style, season, buyer_pos_json, bom_required_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        );
        payload.jobs.forEach((j) => {
          if (!j || !j.jobCode) return;
          insJob.run(
            j.jobCode,
            j.buyer || 'Joe Fresh',
            j.subBrand || 'Regular',
            j.style || '-',
            j.season || '',
            JSON.stringify(j.buyerPos || []),
            JSON.stringify(j.bomRequired || []),
            j.createdAt || todayStr()
          );
        });
      }

      if (Array.isArray(payload.packingLists) && payload.packingLists.length) {
        const insPl = db.prepare(
          'INSERT OR REPLACE INTO packing_lists (id, po_number, job_code, dn_number, supplier, received_date, claim_deadline, file_name, file_hash, items_json, total_qty, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        payload.packingLists.forEach((pl) => {
          if (!pl || !pl.id) return;
          insPl.run(
            pl.id,
            pl.poNumber,
            pl.jobCode || null,
            pl.dnNumber || '',
            pl.supplier || '',
            pl.receivedDate || todayStr(),
            pl.claimDeadline || '',
            pl.fileName || '',
            pl.fileHash || '',
            JSON.stringify(pl.items || []),
            pl.totalQty || 0,
            pl.createdAt || nowStr()
          );
        });
      }

      if (canManagePo && Array.isArray(payload.pos) && payload.pos.length) {
        const existingRevCount = {};
        db.prepare('SELECT po_number, COUNT(*) AS cnt FROM po_revisions GROUP BY po_number').all().forEach((r) => {
          existingRevCount[r.po_number] = r.cnt || 0;
        });
        const insPo = db.prepare(
          `INSERT OR REPLACE INTO pos
           (po_number, job_code, vpo_number, buyer_po, buyer, supplier, style, color, label_type, market, garment_part, wave, has_barcode, claim_window_days, active_revision)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const delItems = db.prepare('DELETE FROM po_items WHERE po_number = ?');
        const delRevs = db.prepare('DELETE FROM po_revisions WHERE po_number = ?');
        const insItem = db.prepare(
          `INSERT INTO po_items
           (po_number, upc, master_upc, case_upc, upc_status, size, color, label_type, qty, garment_qty, ordered_qty, carton_no)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const insRev = db.prepare(
          'INSERT INTO po_revisions (po_number, rev, date, status, by_user, file_name, file_hash, diff_json, items_json, validation_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        payload.pos.forEach((p) => {
          if (!p || !p.poNumber) return;
          const clientRevLen = Array.isArray(p.revisions) ? p.revisions.length : 0;
          if ((existingRevCount[p.poNumber] || 0) > clientRevLen) {
            return; // Jangan timpa PO di server yang sudah memiliki revisi lebih baru dari tab lama
          }
          const hasBar = p.hasBarcode === undefined ? (R.isBarcodeLabelType(p.labelType, undefined, p.buyer) ? 1 : 0) : (p.hasBarcode ? 1 : 0);
          insPo.run(
            p.poNumber,
            p.jobCode || null,
            p.vpoNumber || p.poNumber,
            p.buyerPo || '',
            p.buyer,
            p.supplier,
            p.style,
            p.color,
            p.labelType,
            p.market,
            p.garmentPart || 'ALL',
            p.wave || 'Wave 1',
            hasBar,
            p.claimWindowDays || defaultClaimDays(p.supplier),
            p.activeRevision
          );
          delItems.run(p.poNumber);
          (p.items || []).forEach((it) => {
            insItem.run(
              p.poNumber,
              it.upc || '',
              it.masterUpc || null,
              it.caseUpc || null,
              it.upcStatus || (it.upc ? 'VALID' : (hasBar ? 'PENDING_LAYOUT' : 'NON_BARCODE')),
              it.size,
              it.color || p.color,
              it.labelType || p.labelType,
              it.qty,
              it.garmentQty || null,
              it.orderedQty || it.qty || null,
              it.cartonNo || null
            );
          });
          const prevRevItems = {};
          db.prepare('SELECT rev, items_json FROM po_revisions WHERE po_number = ?').all(p.poNumber).forEach((pr) => {
            prevRevItems[pr.rev] = pr.items_json;
          });
          delRevs.run(p.poNumber);
          (p.revisions || []).forEach((rv) => {
            const rvItemsJson = (Array.isArray(rv.items) && rv.items.length)
              ? JSON.stringify(rv.items)
              : (prevRevItems[rv.rev] || JSON.stringify(p.items || []));
            insRev.run(
              p.poNumber,
              rv.rev,
              rv.date,
              rv.status,
              rv.by,
              rv.file || null,
              rv.fileHash || null,
              JSON.stringify(rv.diff || []),
              rvItemsJson,
              JSON.stringify(rv.validation || { valid: true, errors: [], warnings: [] })
            );
          });
        });
      }

      if (Array.isArray(payload.srs) && payload.srs.length) {
        const existingRows = {};
        db.prepare('SELECT * FROM sample_requests').all().forEach((row) => {
          existingRows[row.id] = row;
        });
        const insSr = db.prepare(
          `INSERT OR REPLACE INTO sample_requests
           (id, sort_order, buyer, style, color, size, qty, required_labels_json, ship_date, status, source, created_by, bag_code, decision, decision_note, held_since, history_json, shipment_json, meta_json, version)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        payload.srs.forEach((s, idx) => {
          if (!s || !s.id) return;
          const prevRow = existingRows[s.id] || null;
          const prevHist = prevRow ? JSON.parse(prevRow.history_json || '[]') : [];
          const prevVer = prevRow ? (Number(prevRow.version) || 1) : 0;
          const clientHist = Array.isArray(s.history) ? s.history : [];
          const clientVer = Number(s.version) || 1;
          const isStaleStatus = !!prevRow && (prevHist.length > clientHist.length || prevVer > clientVer);

          const shipJson = isStaleStatus
            ? (prevRow.shipment_json || (s.shipment ? JSON.stringify(s.shipment) : null))
            : (s.shipment !== undefined ? (s.shipment ? JSON.stringify(s.shipment) : null) : (prevRow ? prevRow.shipment_json : null));
          const prevM = (prevRow && prevRow.meta_json) ? JSON.parse(prevRow.meta_json) : {};
          const metaObj = {
            jobCode: s.jobCode || prevM.jobCode || '',
            sampleType: s.sampleType || prevM.sampleType || 'Pre-Production (PP Sample)',
            submissionRound: Math.max(Number(s.submissionRound) || 1, Number(prevM.submissionRound) || 1),
            destination: s.destination || prevM.destination || '',
            packMethod: s.packMethod || prevM.packMethod || '',
            season: s.season || prevM.season || '',
            attnBuyer: s.attnBuyer || prevM.attnBuyer || '',
            notes: s.notes || prevM.notes || '',
            refDocs: (Array.isArray(prevM.refDocs) && prevM.refDocs.length > (Array.isArray(s.refDocs) ? s.refDocs.length : 0))
              ? prevM.refDocs
              : (Array.isArray(s.refDocs) ? s.refDocs : (Array.isArray(prevM.refDocs) ? prevM.refDocs : [])),
            buyerFeedback: (isStaleStatus && prevM.buyerFeedback) ? prevM.buyerFeedback : (s.buyerFeedback !== undefined ? s.buyerFeedback : (prevM.buyerFeedback || null))
          };
          const nextVer = isStaleStatus
            ? prevVer
            : (Math.max(prevVer, clientVer) + (clientHist.length > prevHist.length ? 1 : 0));
          insSr.run(
            s.id,
            idx,
            s.buyer,
            s.style,
            s.color,
            s.size,
            s.qty,
            JSON.stringify(s.requiredLabels || []),
            s.shipDate,
            isStaleStatus ? prevRow.status : s.status,
            s.source || (prevRow && prevRow.source) || 'Form aplikasi',
            s.createdBy || (prevRow && prevRow.created_by) || 'Marketing',
            isStaleStatus ? (prevRow.bag_code || s.bagCode || null) : (s.bagCode || null),
            isStaleStatus ? (prevRow.decision || s.decision || null) : (s.decision || null),
            isStaleStatus ? (prevRow.decision_note || s.decisionNote || null) : (s.decisionNote || null),
            isStaleStatus ? (prevRow.held_since || s.heldSince || null) : (s.heldSince || null),
            JSON.stringify(isStaleStatus ? prevHist : clientHist),
            shipJson,
            JSON.stringify(metaObj),
            nextVer || 1
          );
        });
      }

      if (canManageReceipts && Array.isArray(payload.receipts) && payload.receipts.length) {
        const existingRcvs = {};
        db.prepare('SELECT * FROM receipts').all().forEach((row) => { existingRcvs[row.id] = row; });
        const insRcv = db.prepare(
          `INSERT OR REPLACE INTO receipts
           (id, sort_order, po_number, supplier, style, date, decision, officer, samples, failed, revision, held_since, proposal, note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        payload.receipts.forEach((r, idx) => {
          if (!r || !r.id) return;
          const prev = existingRcvs[r.id] || null;
          // Jangan biarkan tab Gudang basi mengembalikan keputusan final Marketing (TERIMA/TOLAK/TAHAN) ke MENUNGGU MARKETING
          const prevFinalized = prev && ['TERIMA', 'TOLAK', 'TAHAN'].includes(prev.decision);
          const incomingPending = r.decision === 'MENUNGGU MARKETING';
          const keepServerDecision = prevFinalized && incomingPending;
          insRcv.run(
            r.id,
            idx,
            r.poNumber,
            r.supplier,
            r.style,
            r.date,
            keepServerDecision ? prev.decision : r.decision,
            r.officer,
            r.samples,
            r.failed,
            r.revision || 'R1',
            keepServerDecision ? prev.held_since : (r.heldSince || null),
            r.proposal || (prev ? prev.proposal : null),
            keepServerDecision ? (prev.note || r.note || null) : (r.note || null)
          );
        });
      }

      if (Array.isArray(payload.audit) && payload.audit.length) {
        // Audit log bersifat APPEND-ONLY agar aksi multi-user tidak pernah saling menghapus riwayat
        const existingKeys = new Set(
          db.prepare('SELECT at, user_name, action, object FROM audit_logs ORDER BY id DESC LIMIT 300')
            .all()
            .map((r) => [r.at, r.user_name, r.action, r.object].join('|'))
        );
        const insA = db.prepare('INSERT INTO audit_logs (at, user_name, action, object) VALUES (?, ?, ?, ?)');
        payload.audit.slice(0, 50).reverse().forEach((a) => {
          if (!a || !a.action) return;
          const k = [a.at, a.user, a.action, a.object].join('|');
          if (!existingKeys.has(k)) {
            insA.run(a.at || nowStr(), a.user || 'Sistem', a.action, a.object || '-');
            existingKeys.add(k);
          }
        });
      }

      db.exec('COMMIT');
      cleanupDummyDataKeepUsers();
      notifyChange('sync');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  function upsertJobForPo({ jobCode, buyer, subBrand, style, buyerPo }) {
    if (!jobCode) return;
    const cleanJob = String(jobCode).trim();
    const existing = db.prepare('SELECT * FROM jobs WHERE job_code = ?').get(cleanJob);
    const bomPresetKey = /carter/i.test(buyer)
      ? (subBrand === 'COM' ? "Carter's COM" : subBrand === 'JOY' ? "Carter's JOY" : "Carter's Baby")
      : 'Joe Fresh';
    const defaultBom = (D.BOM_PRESETS && D.BOM_PRESETS[bomPresetKey]) || [];

    if (!existing) {
      db.prepare(
        'INSERT INTO jobs (job_code, buyer, sub_brand, style, season, buyer_pos_json, bom_required_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        cleanJob,
        buyer || 'Joe Fresh',
        subBrand || 'Regular',
        style || '-',
        '',
        JSON.stringify(buyerPo ? [buyerPo] : []),
        JSON.stringify(defaultBom),
        todayStr()
      );
      return;
    }
    const buyerPos = JSON.parse(existing.buyer_pos_json || '[]');
    if (buyerPo && !buyerPos.includes(buyerPo)) buyerPos.push(buyerPo);
    const nextStyle = (!existing.style || existing.style === '-') && style && style !== '-' ? style : existing.style;
    db.prepare('UPDATE jobs SET style = ?, buyer_pos_json = ? WHERE job_code = ?').run(nextStyle, JSON.stringify(buyerPos), cleanJob);
  }

  function processPoUpload({
    poNumber, jobCode, vpoNumber, buyerPo, subBrand, buyer, supplier, style, color, labelType,
    market, garmentPart, wave, hasBarcode, claimWindowDays, manualItems, adapter,
    xlsName, xlsBase64, pdfName, pdfBase64, byUser
  }) {
    const cleanPoNo = String(poNumber || '').trim();
    if (!cleanPoNo) return { ok: false, error: 'Nomor PO / VPO wajib diisi' };

    const snap = getStateSnapshot();
    let currentPo = snap.pos.find((p) => p.poNumber === cleanPoNo);
    const isNewPo = !currentPo;

    const adapterParts = String(adapter || 'Joe Fresh · Hangtag').split('·');
    const defBuyer = (buyer || adapterParts[0] || 'Joe Fresh').trim();
    const defLabelType = (labelType || adapterParts[1] || 'Hangtag').trim();
    const resolvedHasBarcode = typeof hasBarcode === 'boolean'
      ? hasBarcode
      : R.isBarcodeLabelType(defLabelType, undefined, defBuyer);
    const resolvedSupplier = String(supplier || (/joe/i.test(defBuyer) ? 'r-pac Hong Kong' : 'Avery Dennison')).trim();

    if (isNewPo) {
      currentPo = {
        poNumber: cleanPoNo,
        jobCode: jobCode ? String(jobCode).trim() : null,
        vpoNumber: String(vpoNumber || cleanPoNo).trim(),
        buyerPo: String(buyerPo || '').trim(),
        buyer: defBuyer,
        supplier: resolvedSupplier,
        style: String(style || '-').trim(),
        color: String(color || '-').trim(),
        labelType: defLabelType,
        market: String(market || (/carter/i.test(defBuyer) ? 'US' : 'CA')).trim(),
        garmentPart: String(garmentPart || 'ALL').trim(),
        wave: String(wave || 'Wave 1').trim(),
        hasBarcode: resolvedHasBarcode,
        claimWindowDays: Number(claimWindowDays) || defaultClaimDays(resolvedSupplier),
        activeRevision: 'R1',
        items: [],
        revisions: []
      };
    }

    let excelRes = null;
    let pdfRes = null;
    const savedFiles = [];
    const hashes = [];

    if (xlsBase64 && xlsName) {
      const buf = Buffer.from(xlsBase64, 'base64');
      const h = Parsers.sha256(buf).slice(0, 12);
      const safeName = Date.now() + '_' + xlsName.replace(/[^a-zA-Z0-9._-]/g, '_');
      fs.writeFileSync(path.join(UPLOADS_DIR, safeName), buf);
      savedFiles.push(xlsName);
      hashes.push('XLS:' + h);

      try {
        const parsed = Parsers.parseSpreadsheetBuffer(buf, xlsName);
        excelRes = Parsers.extractAndValidateTable(
          parsed,
          currentPo.color,
          currentPo.labelType,
          currentPo.poNumber,
          currentPo.style,
          { buyer: currentPo.buyer, hasBarcode: currentPo.hasBarcode }
        );
        if (excelRes.styleDetected && (!currentPo.style || currentPo.style === '-')) currentPo.style = excelRes.styleDetected;
        if (excelRes.colorDetected && (!currentPo.color || currentPo.color === '-')) currentPo.color = excelRes.colorDetected;
        if (excelRes.jobDetected && !currentPo.jobCode) currentPo.jobCode = excelRes.jobDetected;
        if (excelRes.poDetected && !currentPo.buyerPo) currentPo.buyerPo = excelRes.poDetected;
        if (excelRes.supplierDetected && !supplier) {
          currentPo.supplier = excelRes.supplierDetected;
          currentPo.claimWindowDays = Number(claimWindowDays) || defaultClaimDays(excelRes.supplierDetected);
        }
        // Packing List multi-job (mis. r-pac POB*.xls / DMS*.xlsx): ambil hanya baris milik VPO ini
        const vpoFilter = Parsers.filterItemsForVpo(excelRes.items, currentPo.vpoNumber || currentPo.poNumber);
        if (vpoFilter.applied) {
          if (!vpoFilter.items.length) {
            excelRes.errors = (excelRes.errors || []).concat('M-16: Berkas ' + xlsName + ' tidak memuat baris untuk VPO ' + (currentPo.vpoNumber || currentPo.poNumber) + '.');
          } else if (vpoFilter.removed) {
            excelRes.warnings = (excelRes.warnings || []).concat('M-16: ' + vpoFilter.removed + ' baris milik VPO / job lain di berkas ' + xlsName + ' diabaikan.');
          }
          excelRes.items = vpoFilter.items;
        }
        // Untuk PO multi-color (mis. BLACK + BRIGHT WHITE), rangkum warna unik
        const colors = Array.from(new Set((excelRes.items || []).map((i) => String(i.color || '').trim()).filter((c) => c && c !== '-')));
        if (colors.length > 1 && (!currentPo.color || currentPo.color === '-' || currentPo.color === 'ASST')) {
          currentPo.color = colors.join(' / ');
        } else if (colors.length === 1 && (!currentPo.color || currentPo.color === '-')) {
          currentPo.color = colors[0];
        }
      } catch (e) {
        excelRes = { items: [], errors: ['M-08: Gagal membaca file Excel (' + e.message + ')'], warnings: [] };
      }
    }

    if (pdfBase64 && pdfName) {
      const buf = Buffer.from(pdfBase64, 'base64');
      const h = Parsers.sha256(buf).slice(0, 12);
      const safeName = Date.now() + '_' + pdfName.replace(/[^a-zA-Z0-9._-]/g, '_');
      fs.writeFileSync(path.join(UPLOADS_DIR, safeName), buf);
      savedFiles.push(pdfName);
      hashes.push('PDF:' + h);

      try {
        pdfRes = Parsers.parsePdfLayoutBuffer(buf, currentPo.color, currentPo.labelType, {
          buyer: currentPo.buyer,
          hasBarcode: currentPo.hasBarcode
        });
      } catch (e) {
        pdfRes = { items: [], errors: ['L-01: Gagal membaca file PDF (' + e.message + ')'], warnings: [] };
      }
    }

    const comparison = Parsers.compareAndBuildDiff(currentPo, excelRes, pdfRes, {
      manualItems: manualItems,
      hasBarcode: currentPo.hasBarcode
    });
    const nextRev = 'R' + (currentPo.revisions.length + 1);
    const fileLabel = savedFiles.join(' + ');
    const hashLabel = hashes.join(', ');

    if (!comparison.valid) {
      logAudit(byUser || 'Purchasing', 'Unggah revisi ditolak validasi (' + comparison.errors.length + ' kesalahan)', 'PO ' + cleanPoNo);
      return {
        ok: false,
        rev: nextRev,
        file: fileLabel,
        fileHash: hashLabel,
        validation: comparison
      };
    }

    if (currentPo.jobCode) {
      upsertJobForPo({
        jobCode: currentPo.jobCode,
        buyer: currentPo.buyer,
        subBrand: subBrand,
        style: currentPo.style,
        buyerPo: currentPo.buyerPo
      });
    }

    if (isNewPo) {
      db.prepare(
        `INSERT INTO pos
         (po_number, job_code, vpo_number, buyer_po, buyer, supplier, style, color, label_type, market, garment_part, wave, has_barcode, claim_window_days, active_revision)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        currentPo.poNumber,
        currentPo.jobCode || null,
        currentPo.vpoNumber || currentPo.poNumber,
        currentPo.buyerPo || '',
        currentPo.buyer,
        currentPo.supplier,
        currentPo.style,
        currentPo.color,
        currentPo.labelType,
        currentPo.market,
        currentPo.garmentPart || 'ALL',
        currentPo.wave || 'Wave 1',
        currentPo.hasBarcode ? 1 : 0,
        currentPo.claimWindowDays || 7,
        'R1'
      );
      const insItem = db.prepare(
        `INSERT INTO po_items
         (po_number, upc, master_upc, case_upc, upc_status, size, color, label_type, qty, garment_qty, ordered_qty, carton_no)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      (comparison.items || []).forEach((it) => {
        insItem.run(
          currentPo.poNumber,
          it.upc || '',
          it.masterUpc || null,
          it.caseUpc || null,
          it.upcStatus || (it.upc ? 'VALID' : (currentPo.hasBarcode ? 'PENDING_LAYOUT' : 'NON_BARCODE')),
          it.size,
          it.color || currentPo.color,
          it.labelType || currentPo.labelType,
          it.qty,
          it.garmentQty || null,
          it.qty || null,
          it.cartonNo || null
        );
      });
    } else if (manualItems && manualItems.length) {
      // Perbarui item jika Purchasing mengisi UPC manual dari Proof PDF pada PO yang sudah ada
      db.prepare('UPDATE pos SET job_code = COALESCE(?, job_code), buyer_po = COALESCE(NULLIF(?, \'\'), buyer_po) WHERE po_number = ?')
        .run(currentPo.jobCode || null, currentPo.buyerPo || '', cleanPoNo);
    }

    db.prepare("UPDATE po_revisions SET status = 'Digantikan' WHERE po_number = ? AND status = 'Menunggu aktivasi'").run(cleanPoNo);
    db.prepare(
      `INSERT INTO po_revisions
       (po_number, rev, date, status, by_user, file_name, file_hash, diff_json, items_json, validation_json)
       VALUES (?, ?, ?, 'Menunggu aktivasi', ?, ?, ?, ?, ?, ?)`
    ).run(
      cleanPoNo,
      nextRev,
      todayStr(),
      byUser || 'Purchasing',
      fileLabel,
      hashLabel,
      JSON.stringify(comparison.diff),
      JSON.stringify(comparison.items),
      JSON.stringify({
        valid: true,
        errors: comparison.errors,
        warnings: comparison.warnings,
        adapter: adapter,
        pdfProofType: comparison.pdfProofType,
        hasBarcode: currentPo.hasBarcode
      })
    );

    logAudit(byUser || 'Purchasing', (isNewPo ? 'Mendaftarkan PO baru & revisi ' : 'Mengunggah & memvalidasi revisi ') + nextRev + ' (' + fileLabel + ')', 'PO ' + cleanPoNo);
    return {
      ok: true,
      rev: nextRev,
      file: fileLabel,
      fileHash: hashLabel,
      validation: comparison,
      state: getStateSnapshot()
    };
  }

  function processPackingListUpload({ poNumber, dnNumber, supplier, receivedDate, fileName, fileBase64, byUser }) {
    const cleanPoNo = String(poNumber || '').trim();
    if (!cleanPoNo) return { ok: false, error: 'Pilih PO / VPO tujuan terlebih dahulu' };
    if (!fileBase64 || !fileName) return { ok: false, error: 'File Packing List wajib diunggah' };

    const snap = getStateSnapshot();
    const po = snap.pos.find((p) => p.poNumber === cleanPoNo);
    if (!po) return { ok: false, error: 'PO ' + cleanPoNo + ' tidak ditemukan di master data' };

    const buf = Buffer.from(fileBase64, 'base64');
    const hash = Parsers.sha256(buf).slice(0, 12);
    const safeName = Date.now() + '_PL_' + fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    fs.writeFileSync(path.join(UPLOADS_DIR, safeName), buf);

    let items = [];
    let totalQty = 0;
    let parsedDn = String(dnNumber || '').trim();
    let parsedSupplier = String(supplier || po.supplier || '').trim();
    const warnings = [];

    try {
      if (fileName.toLowerCase().endsWith('.pdf')) {
        const pdfRes = Parsers.parsePdfLayoutBuffer(buf, po.color, po.labelType, { buyer: po.buyer, hasBarcode: po.hasBarcode });
        items = pdfRes.items || [];
        warnings.push.apply(warnings, pdfRes.warnings || []);
      } else {
        const parsed = Parsers.parseSpreadsheetBuffer(buf, fileName);
        const tableRes = Parsers.extractAndValidateTable(parsed, po.color, po.labelType, po.poNumber, po.style, { buyer: po.buyer, hasBarcode: po.hasBarcode });
        if (tableRes.errors && tableRes.errors.length) {
          return { ok: false, error: tableRes.errors.join('; '), validation: tableRes };
        }
        items = tableRes.items || [];
        warnings.push.apply(warnings, tableRes.warnings || []);
        const plFilter = Parsers.filterItemsForVpo(items, po.vpoNumber || po.poNumber);
        if (plFilter.applied) {
          if (!plFilter.items.length) {
            return { ok: false, error: 'M-16: Packing List ' + fileName + ' tidak memuat baris untuk VPO ' + (po.vpoNumber || po.poNumber) };
          }
          if (plFilter.removed) warnings.push('M-16: ' + plFilter.removed + ' baris milik VPO / job lain diabaikan');
          items = plFilter.items;
        }
        if (tableRes.supplierDetected && !supplier) parsedSupplier = tableRes.supplierDetected;
        if (!parsedDn && items[0] && items[0].soNo) parsedDn = items[0].soNo;
      }
      totalQty = items.reduce((acc, it) => acc + (Number(it.qty) || 0), 0);
    } catch (e) {
      return { ok: false, error: 'Gagal membaca Packing List (' + e.message + ')' };
    }

    const recDate = receivedDate || todayStr();
    const winDays = po.claimWindowDays || defaultClaimDays(parsedSupplier);
    const claimDeadline = addDaysIso(recDate, winDays);
    const plId = 'PL-' + Date.now().toString().slice(-6);

    db.prepare(
      `INSERT INTO packing_lists
       (id, po_number, job_code, dn_number, supplier, received_date, claim_deadline, file_name, file_hash, items_json, total_qty, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      plId,
      cleanPoNo,
      po.jobCode || null,
      parsedDn || fileName.replace(/\.(xlsx|xls|zip|csv|pdf)$/i, ''),
      parsedSupplier,
      recDate,
      claimDeadline,
      fileName,
      hash,
      JSON.stringify(items),
      totalQty,
      nowStr()
    );

    logAudit(byUser || 'Gudang', 'Mengunggah Packing List kedatangan ' + plId + ' (' + totalQty + ' pcs, batas klaim ' + claimDeadline + ')', 'PO ' + cleanPoNo);
    return {
      ok: true,
      packingList: {
        id: plId,
        poNumber: cleanPoNo,
        dnNumber: parsedDn,
        supplier: parsedSupplier,
        receivedDate: recDate,
        claimDeadline: claimDeadline,
        fileName: fileName,
        fileHash: hash,
        items: items,
        totalQty: totalQty,
        warnings: warnings
      },
      state: getStateSnapshot()
    };
  }

  function saveEvidencePhoto({ poNumber, upc, box, userName, dataUrl }) {
    const m = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i.exec(String(dataUrl || ''));
    const rawBuf = m ? Buffer.from(m[2], 'base64') : Buffer.from(String(dataUrl || ''), 'utf8');
    const ext = m ? (m[1] === 'jpeg' ? 'jpg' : m[1]) : 'png';
    const poFolder = path.join(EVIDENCE_DIR, String(poNumber || 'UMUM').replace(/[^a-zA-Z0-9_-]/g, '_'));
    if (!fs.existsSync(poFolder)) fs.mkdirSync(poFolder, { recursive: true });
    const fileName = Date.now() + '_' + String(upc || 'scan').replace(/[^0-9a-zA-Z]/g, '') + '.' + ext;
    const fullPath = path.join(poFolder, fileName);
    fs.writeFileSync(fullPath, rawBuf);
    const hash = Parsers.sha256(rawBuf).slice(0, 16);

    db.prepare(
      'INSERT INTO evidence_photos (po_number, upc, box, user_name, file_path, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(poNumber || 'UMUM', upc || '-', box || 1, userName || 'Petugas', 'storage/evidence/' + path.basename(poFolder) + '/' + fileName, hash, nowStr());

    return {
      ok: true,
      filePath: 'storage/evidence/' + path.basename(poFolder) + '/' + fileName,
      sha256: hash
    };
  }

  function decodeBase64File(input) {
    const raw = String(input || '');
    const m = /^data:([^;]+);base64,(.+)$/i.exec(raw);
    return Buffer.from(m ? m[2] : raw, 'base64');
  }

  function saveSrShipment({ srId, courier, awbNumber, shippedDate, note, byUser, awbFile, extraDocs, appendOnly }) {
    const cleanId = String(srId || '').trim();
    if (!cleanId) return { ok: false, error: 'ID Sample Request wajib diisi.' };
    const row = db.prepare('SELECT * FROM sample_requests WHERE id = ?').get(cleanId);
    if (!row) return { ok: false, error: 'Sample Request tidak ditemukan: ' + cleanId };

    const existing = row.shipment_json ? JSON.parse(row.shipment_json) : null;
    const isAppend = !!appendOnly && !!existing;
    const cleanAwb = String(awbNumber || (existing && existing.awbNumber) || '').trim();
    const cleanCourier = String(courier || (existing && existing.courier) || 'DHL Express').trim();
    const cleanDate = String(shippedDate || (existing && existing.shippedDate) || todayStr()).trim();
    const cleanNote = note !== undefined ? String(note || '').trim() : String((existing && existing.note) || '').trim();

    if (!isAppend) {
      if (!cleanAwb) return { ok: false, error: 'Nomor RWBILL / AWB wajib diisi sebelum mengirim sample ke buyer.' };
      if (!awbFile || !awbFile.base64 || !awbFile.name) {
        return { ok: false, error: 'File bukti RWBILL / AWB (PDF atau foto resi) wajib dilampirkan.' };
      }
    }

    const safeSr = cleanId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const srFolder = path.join(SHIPMENTS_DIR, safeSr);
    if (!fs.existsSync(srFolder)) fs.mkdirSync(srFolder, { recursive: true });

    const savedDocs = (existing && Array.isArray(existing.documents)) ? existing.documents.slice() : [];
    const writeOneDoc = (docObj, kindLabel) => {
      if (!docObj || !docObj.base64 || !docObj.name) return null;
      const buf = decodeBase64File(docObj.base64);
      if (!buf.length) return null;
      const origName = String(docObj.name).replace(/[\\/:*?"<>|]+/g, '_');
      const ext = path.extname(origName).toLowerCase() || '.bin';
      const stem = path.basename(origName, ext).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 48) || 'dokumen';
      const storedName = Date.now() + '_' + Math.random().toString(36).slice(2, 6) + '_' + stem + ext;
      const fullPath = path.join(srFolder, storedName);
      fs.writeFileSync(fullPath, buf);
      const hash = Parsers.sha256(buf).slice(0, 16);
      const item = {
        kind: docObj.kind || kindLabel,
        fileName: origName,
        filePath: 'storage/shipments/' + safeSr + '/' + storedName,
        sizeBytes: buf.length,
        sha256: hash,
        uploadedAt: nowStr(),
        uploadedBy: byUser || 'Marketing'
      };
      savedDocs.push(item);
      return item;
    };

    if (awbFile && awbFile.base64) writeOneDoc(awbFile, 'RWBILL / AWB');
    if (Array.isArray(extraDocs)) {
      extraDocs.forEach((d) => writeOneDoc(d, 'Dokumen Penunjang'));
    }

    if (isAppend && savedDocs.length === ((existing && existing.documents && existing.documents.length) || 0)) {
      return { ok: false, error: 'Pilih minimal satu dokumen penunjang untuk diunggah.' };
    }

    const shipment = {
      courier: cleanCourier,
      awbNumber: cleanAwb,
      shippedDate: cleanDate,
      shippedBy: (existing && existing.shippedBy) || byUser || 'Marketing',
      shippedAt: (existing && existing.shippedAt) || nowStr(),
      note: cleanNote,
      documents: savedDocs
    };

    const history = JSON.parse(row.history_json || '[]');
    if (isAppend) {
      history.push({
        status: 'Dokumen kirim ditambahkan',
        by: byUser || 'Marketing',
        at: nowStr(),
        note: 'RWBILL/AWB ' + cleanAwb + ' · total ' + savedDocs.length + ' dokumen'
      });
      db.prepare('UPDATE sample_requests SET shipment_json = ?, history_json = ?, version = version + 1 WHERE id = ?')
        .run(JSON.stringify(shipment), JSON.stringify(history), cleanId);
      logAudit(byUser || 'Marketing', 'Menambahkan dokumen pengiriman (RWBILL ' + cleanAwb + ')', cleanId);
    } else {
      history.push({
        status: 'Terkirim',
        by: byUser || 'Marketing',
        at: nowStr(),
        note: 'RWBILL/AWB ' + cleanAwb + ' (' + cleanCourier + ') · ' + savedDocs.length + ' dokumen' + (cleanNote ? ' · ' + cleanNote : '')
      });
      db.prepare(
        `UPDATE sample_requests
         SET decision = 'LULUS', decision_note = ?, status = 'Terkirim', held_since = NULL, shipment_json = ?, history_json = ?, version = version + 1
         WHERE id = ?`
      ).run(cleanNote || ('RWBILL/AWB ' + cleanAwb + ' (' + cleanCourier + ')'), JSON.stringify(shipment), JSON.stringify(history), cleanId);
      logAudit(byUser || 'Marketing', 'Mengirim sample ke buyer (RWBILL ' + cleanAwb + ' · ' + cleanCourier + ')', cleanId);
    }

    notifyChange('sr', { srId: cleanId });
    return {
      ok: true,
      shipment: shipment,
      state: getStateSnapshot()
    };
  }

  function saveSrRefDoc({ srId, files, byUser }) {
    const cleanId = String(srId || '').trim();
    if (!cleanId) return { ok: false, error: 'ID Sample Request wajib diisi.' };
    const row = db.prepare('SELECT * FROM sample_requests WHERE id = ?').get(cleanId);
    if (!row) return { ok: false, error: 'Sample Request tidak ditemukan: ' + cleanId };
    const list = Array.isArray(files) ? files : [];
    if (!list.length) return { ok: false, error: 'Pilih minimal satu file acuan (BOM / Submission Form / Instruksi).' };

    const safeSr = cleanId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const srFolder = path.join(SHIPMENTS_DIR, safeSr);
    if (!fs.existsSync(srFolder)) fs.mkdirSync(srFolder, { recursive: true });

    const meta = row.meta_json ? JSON.parse(row.meta_json) : {};
    const refDocs = Array.isArray(meta.refDocs) ? meta.refDocs.slice() : [];
    let added = 0;

    list.forEach((docObj) => {
      if (!docObj || !docObj.base64 || !docObj.name) return;
      const buf = decodeBase64File(docObj.base64);
      if (!buf.length) return;
      const origName = String(docObj.name).replace(/[\\/:*?"<>|]+/g, '_');
      const ext = path.extname(origName).toLowerCase() || '.bin';
      const stem = path.basename(origName, ext).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 48) || 'acuan';
      const storedName = 'ref_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6) + '_' + stem + ext;
      fs.writeFileSync(path.join(srFolder, storedName), buf);
      refDocs.push({
        kind: docObj.kind || 'Acuan BOM / Submission Form',
        fileName: origName,
        filePath: 'storage/shipments/' + safeSr + '/' + storedName,
        sizeBytes: buf.length,
        sha256: Parsers.sha256(buf).slice(0, 16),
        uploadedAt: nowStr(),
        uploadedBy: byUser || 'Marketing'
      });
      added++;
    });

    if (!added) return { ok: false, error: 'Berkas acuan kosong atau tidak valid.' };
    meta.refDocs = refDocs;
    db.prepare('UPDATE sample_requests SET meta_json = ?, version = version + 1 WHERE id = ?').run(JSON.stringify(meta), cleanId);
    logAudit(byUser || 'Marketing', 'Melampirkan ' + added + ' dokumen acuan sample', cleanId);
    notifyChange('sr', { srId: cleanId });
    return { ok: true, refDocs: refDocs, state: getStateSnapshot() };
  }

  function saveSrBuyerFeedback({ srId, status, reviewer, date, comment, byUser }) {
    const cleanId = String(srId || '').trim();
    const cleanStatus = String(status || '').trim();
    if (!cleanId) return { ok: false, error: 'ID Sample Request wajib diisi.' };
    if (cleanStatus !== 'Approved' && cleanStatus !== 'Rejected') {
      return { ok: false, error: 'Status respon buyer harus Approved atau Rejected.' };
    }
    const row = db.prepare('SELECT * FROM sample_requests WHERE id = ?').get(cleanId);
    if (!row) return { ok: false, error: 'Sample Request tidak ditemukan: ' + cleanId };

    const meta = row.meta_json ? JSON.parse(row.meta_json) : {};
    const fb = {
      status: cleanStatus,
      reviewer: String(reviewer || '').trim() || 'Buyer',
      date: String(date || todayStr()).trim(),
      comment: String(comment || '').trim(),
      recordedBy: byUser || 'Marketing',
      recordedAt: nowStr()
    };
    meta.buyerFeedback = fb;

    const history = JSON.parse(row.history_json || '[]');
    history.push({
      status: 'Respon Buyer: ' + cleanStatus,
      by: byUser || 'Marketing',
      at: nowStr(),
      note: fb.reviewer + (fb.comment ? ' · ' + fb.comment : '')
    });

    db.prepare('UPDATE sample_requests SET meta_json = ?, history_json = ?, version = version + 1 WHERE id = ?')
      .run(JSON.stringify(meta), JSON.stringify(history), cleanId);
    logAudit(byUser || 'Marketing', 'Mencatat respon buyer (' + cleanStatus + ')', cleanId);
    notifyChange('sr', { srId: cleanId });
    return { ok: true, buyerFeedback: fb, state: getStateSnapshot() };
  }

  function deleteSrDoc({ srId, section, filePath, byUser }) {
    const cleanId = String(srId || '').trim();
    const cleanPath = String(filePath || '').trim();
    if (!cleanId || !cleanPath) return { ok: false, error: 'Parameter hapus dokumen tidak lengkap.' };
    const row = db.prepare('SELECT * FROM sample_requests WHERE id = ?').get(cleanId);
    if (!row) return { ok: false, error: 'Sample Request tidak ditemukan: ' + cleanId };

    let removedName = '';
    if (section === 'shipment') {
      const sh = row.shipment_json ? JSON.parse(row.shipment_json) : null;
      if (!sh || !Array.isArray(sh.documents)) return { ok: false, error: 'Dokumen pengiriman tidak ditemukan.' };
      const target = sh.documents.find((d) => d.filePath === cleanPath);
      if (!target) return { ok: false, error: 'Berkas tidak ditemukan di daftar pengiriman.' };
      const awbCount = sh.documents.filter((d) => d.kind === 'RWBILL / AWB').length;
      if (target.kind === 'RWBILL / AWB' && awbCount <= 1) {
        return { ok: false, error: 'Minimal 1 berkas RWBILL / AWB wajib tetap terlampir. Unggah penggantinya dulu sebelum menghapus.' };
      }
      removedName = target.fileName || cleanPath;
      sh.documents = sh.documents.filter((d) => d.filePath !== cleanPath);
      db.prepare('UPDATE sample_requests SET shipment_json = ?, version = version + 1 WHERE id = ?').run(JSON.stringify(sh), cleanId);
    } else {
      const meta = row.meta_json ? JSON.parse(row.meta_json) : {};
      const list = Array.isArray(meta.refDocs) ? meta.refDocs : [];
      const target = list.find((d) => d.filePath === cleanPath);
      if (!target) return { ok: false, error: 'Dokumen acuan tidak ditemukan.' };
      removedName = target.fileName || cleanPath;
      meta.refDocs = list.filter((d) => d.filePath !== cleanPath);
      db.prepare('UPDATE sample_requests SET meta_json = ?, version = version + 1 WHERE id = ?').run(JSON.stringify(meta), cleanId);
    }

    // Hapus file fisik hanya bila berada aman di dalam SHIPMENTS_DIR
    try {
      const fullPath = path.resolve(ROOT_DIR, cleanPath);
      if (fullPath.indexOf(path.resolve(SHIPMENTS_DIR)) === 0 && fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    } catch (e) {}

    logAudit(byUser || 'Marketing', 'Menghapus lampiran ' + removedName, cleanId);
    notifyChange('sr', { srId: cleanId });
    return { ok: true, state: getStateSnapshot() };
  }

  // ---- HELPER SIMPAN FOTO BUKTI KE STORAGE ----
  function saveBase64PhotoFile(folderName, prefix, dataUrl, fallbackName) {
    if (!dataUrl || typeof dataUrl !== 'string') return '';
    const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    const ext = m ? (m[1].includes('png') ? '.png' : m[1].includes('webp') ? '.webp' : '.jpg') : (path.extname(fallbackName || '.jpg') || '.jpg');
    const rawB64 = m ? m[2] : dataUrl;
    const buf = Buffer.from(rawB64, 'base64');
    if (!buf.length) return '';
    const dir = path.join(EVIDENCE_DIR, folderName.replace(/[^a-zA-Z0-9._-]/g, '_'));
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const fname = prefix + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6) + ext;
    fs.writeFileSync(path.join(dir, fname), buf);
    return 'storage/evidence/' + folderName.replace(/[^a-zA-Z0-9._-]/g, '_') + '/' + fname;
  }

  // ---- ATOMIC MULTI-USER: PEMERIKSAAN AKHIR SAMPLE PER POTONG (TITIK 4) ----
  function saveSrPieceCheck({ srId, pieceNo, labelName, mode, upc, manual, visualOk, photoOk, evidenceDataUrl, thumbUrl, sizeNote, source, inspectorName }) {
    const cleanId = String(srId || '').trim();
    const pNo = Math.max(1, Number(pieceNo) || 1);
    const lbl = String(labelName || '').trim();
    if (!cleanId || !lbl) return { ok: false, error: 'SR dan nama label wajib diisi.' };
    const srRow = db.prepare('SELECT id FROM sample_requests WHERE id = ?').get(cleanId);
    if (!srRow) return { ok: false, error: 'Sample Request tidak ditemukan.' };

    const prev = db.prepare('SELECT * FROM sr_piece_checks WHERE sr_id = ? AND piece_no = ? AND label_name = ?').get(cleanId, pNo, lbl);
    let photoPath = (prev && prev.photo_path) || '';
    if (evidenceDataUrl) {
      const saved = saveBase64PhotoFile(cleanId, 'P' + pNo + '_' + lbl.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12), evidenceDataUrl);
      if (saved) photoPath = saved;
    }

    const nextMode = mode || (prev && prev.mode) || 'BARCODE';
    const nextUpc = upc !== undefined ? String(upc || '') : ((prev && prev.upc) || '');
    const nextManual = manual !== undefined ? (manual ? 1 : 0) : ((prev && prev.manual) || 0);
    const nextVisual = visualOk !== undefined ? (visualOk ? 1 : 0) : ((prev && prev.visual_ok) || 0);
    const nextPhotoOk = (photoOk || !!photoPath || (prev && prev.photo_ok)) ? 1 : 0;
    // Jangan simpan base64 di kolom thumb_url SQLite agar payload bootstrap tetap ringan untuk HP/Tablet
    const cleanPrevThumb = (prev && prev.thumb_url && prev.thumb_url.indexOf('data:') !== 0) ? prev.thumb_url : '';
    const nextThumb = photoPath ? ('/' + photoPath) : cleanPrevThumb;
    const nextSizeNote = sizeNote !== undefined ? String(sizeNote || '') : ((prev && prev.size_note) || '');
    const nextSource = source || (prev && prev.source) || 'kamera';
    const who = String(inspectorName || 'Petugas Sample').trim();

    db.prepare(`
      INSERT OR REPLACE INTO sr_piece_checks
      (sr_id, piece_no, label_name, mode, upc, manual, visual_ok, photo_ok, photo_path, thumb_url, size_note, source, inspector_name, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(cleanId, pNo, lbl, nextMode, nextUpc, nextManual, nextVisual, nextPhotoOk, photoPath, nextThumb, nextSizeNote, nextSource, who, nowStr());

    notifyChange('sr_piece', { srId: cleanId, pieceNo: pNo });
    return { ok: true, photoPath: photoPath, state: getStateSnapshot() };
  }

  function clearSrPieceChecks({ srId, pieceNo, byUser }) {
    const cleanId = String(srId || '').trim();
    const pNo = Math.max(1, Number(pieceNo) || 1);
    const row = db.prepare('SELECT * FROM sample_requests WHERE id = ?').get(cleanId);
    if (!row) return { ok: false, error: 'Sample Request tidak ditemukan.' };
    db.prepare('DELETE FROM sr_piece_checks WHERE sr_id = ? AND piece_no = ?').run(cleanId, pNo);
    const hist = JSON.parse(row.history_json || '[]');
    hist.push({ status: 'GAGAL periksa akhir', by: byUser || 'Sample', at: nowStr(), note: 'Potong #' + pNo + ' ditolak & direset' });
    db.prepare('UPDATE sample_requests SET history_json = ?, version = version + 1 WHERE id = ?').run(JSON.stringify(hist), cleanId);
    logAudit(byUser || 'Sample', 'Pemeriksaan akhir GAGAL (Potong #' + pNo + ')', cleanId);
    notifyChange('sr', { srId: cleanId });
    return { ok: true, state: getStateSnapshot() };
  }

  function completeSrFinalCheck({ srId, byUser }) {
    const cleanId = String(srId || '').trim();
    const row = db.prepare('SELECT * FROM sample_requests WHERE id = ?').get(cleanId);
    if (!row) return { ok: false, error: 'Sample Request tidak ditemukan.' };
    const totalPieces = Math.max(1, Number(row.qty) || 1);
    const reqLabels = JSON.parse(row.required_labels_json || '[]');
    const checks = db.prepare('SELECT * FROM sr_piece_checks WHERE sr_id = ?').all(cleanId);

    const snap = getStateSnapshot();
    const upcMap = {};
    (snap.pos || []).forEach((p) => {
      if (String(p.style || '').toUpperCase() !== String(row.style || '').toUpperCase()) return;
      (p.items || []).forEach((i) => {
        if (!i.upc) return;
        const cMatch = !row.color || !i.color || String(i.color).toUpperCase() === String(row.color).toUpperCase();
        if (cMatch && !upcMap[i.size]) upcMap[i.size] = i.upc;
      });
    });

    for (let p = 1; p <= totalPieces; p++) {
      const scanObj = {};
      checks.filter((c) => c.piece_no === p).forEach((c) => {
        scanObj[c.label_name] = {
          mode: c.mode,
          upc: c.upc || '',
          manual: !!c.manual,
          visualOk: !!c.visual_ok,
          photoOk: !!c.photo_ok
        };
      });
      const res = R.finalCheck({
        buyer: row.buyer, style: row.style, color: row.color, size: row.size,
        requiredLabels: reqLabels, upcBySize: upcMap, requireCameraPhoto: true
      }, scanObj);
      if (!res.pass) {
        return { ok: false, error: 'Potong #' + p + ' belum lengkap terverifikasi kamera di server.', firstUnchecked: p };
      }
    }

    const hist = JSON.parse(row.history_json || '[]');
    const inspectors = Array.from(new Set(checks.map((c) => c.inspector_name).filter(Boolean)));
    hist.push({
      status: 'Lulus periksa',
      by: byUser || 'Sample',
      at: nowStr(),
      note: 'Semua ' + totalPieces + '/' + totalPieces + ' potong lulus pemeriksaan kamera' + (inspectors.length > 1 ? ' (Tim: ' + inspectors.join(', ') + ')' : '')
    });
    db.prepare('UPDATE sample_requests SET status = ?, history_json = ?, version = version + 1 WHERE id = ?')
      .run('Lulus periksa', JSON.stringify(hist), cleanId);
    logAudit(byUser || 'Sample', 'Pemeriksaan akhir LULUS (' + totalPieces + ' potong kamera wajib)', cleanId);
    notifyChange('sr', { srId: cleanId });
    return { ok: true, state: getStateSnapshot() };
  }

  // ---- PILAR B: PENGGANTIAN / RE-ISSUE LABEL SAMPLE (WAJIB FOTO BUKTI CACAT) ----
  function createSrReplacement({ srId, qtyReplace, labels, reason, notes, defectPhotoDataUrl, defectPhotoName, byUser }) {
    const cleanId = String(srId || '').trim();
    const qty = Math.max(1, Number(qtyReplace) || 0);
    const lbls = Array.isArray(labels) ? labels.filter(Boolean) : [];
    const rsn = String(reason || '').trim();
    if (!cleanId) return { ok: false, error: 'Sample Request wajib dipilih.' };
    if (!lbls.length) return { ok: false, error: 'Pilih minimal 1 jenis label/hangtag pengganti.' };
    if (!rsn) return { ok: false, error: 'Alasan cacat/reject wajib diisi.' };
    if (!defectPhotoDataUrl) {
      return { ok: false, error: 'Foto bukti baju/label yang rusak WAJIB dilampirkan sebelum meminta penggantian ke Gudang.' };
    }
    const srRow = db.prepare('SELECT * FROM sample_requests WHERE id = ?').get(cleanId);
    if (!srRow) return { ok: false, error: 'Sample Request tidak ditemukan.' };

    const photoPath = saveBase64PhotoFile('replacements_' + cleanId, 'DEFECT', defectPhotoDataUrl, defectPhotoName);
    if (!photoPath) return { ok: false, error: 'Gagal menyimpan file foto bukti cacat.' };

    const existing = db.prepare('SELECT id FROM sr_replacements').all();
    let maxN = 0;
    existing.forEach((r) => {
      const m = String(r.id || '').match(/(\d+)$/);
      if (m) maxN = Math.max(maxN, Number(m[1]));
    });
    const rplId = 'RPL-' + String(new Date().getFullYear()) + '-' + String(maxN + 1).padStart(4, '0');

    db.prepare(`
      INSERT INTO sr_replacements
      (id, sr_id, requested_by, requested_at, qty_replace, labels_json, reason, notes, defect_photo_path, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Diminta')
    `).run(rplId, cleanId, byUser || 'Sample', nowStr(), qty, JSON.stringify(lbls), rsn, String(notes || '').trim(), photoPath);

    const hist = JSON.parse(srRow.history_json || '[]');
    hist.push({ status: 'Minta Penggantian Label (' + rplId + ')', by: byUser || 'Sample', at: nowStr(), note: qty + ' pcs · ' + rsn + ' · ' + lbls.join(', ') });
    db.prepare('UPDATE sample_requests SET history_json = ?, version = version + 1 WHERE id = ?').run(JSON.stringify(hist), cleanId);

    logAudit(byUser || 'Sample', 'Mengajukan penggantian label ' + qty + ' pcs (' + rsn + ')', rplId + ' / ' + cleanId);
    notifyChange('sr_replacement', { srId: cleanId, rplId: rplId });
    return { ok: true, id: rplId, photoPath: photoPath, state: getStateSnapshot() };
  }

  function issueSrReplacement({ replacementId, verifiedScans, byUser }) {
    const id = String(replacementId || '').trim();
    const row = db.prepare('SELECT * FROM sr_replacements WHERE id = ?').get(id);
    if (!row) return { ok: false, error: 'Tiket penggantian tidak ditemukan.' };
    if (row.status !== 'Diminta') return { ok: false, error: 'Tiket penggantian sudah diproses (' + row.status + ').' };

    db.prepare(`
      UPDATE sr_replacements
      SET status = 'Dikeluarkan Gudang', issued_by = ?, issued_at = ?, verified_scans_json = ?
      WHERE id = ?
    `).run(byUser || 'Gudang', nowStr(), JSON.stringify(verifiedScans || {}), id);

    const srRow = db.prepare('SELECT * FROM sample_requests WHERE id = ?').get(row.sr_id);
    if (srRow) {
      const hist = JSON.parse(srRow.history_json || '[]');
      hist.push({ status: 'Penggantian Dikeluarkan Gudang (' + id + ')', by: byUser || 'Gudang', at: nowStr(), note: row.qty_replace + ' pcs terverifikasi' });
      db.prepare('UPDATE sample_requests SET history_json = ?, version = version + 1 WHERE id = ?').run(JSON.stringify(hist), row.sr_id);
    }
    logAudit(byUser || 'Gudang', 'Mengeluarkan ' + row.qty_replace + ' pcs label pengganti terverifikasi', id + ' / ' + row.sr_id);
    notifyChange('sr_replacement', { srId: row.sr_id, rplId: id });
    return { ok: true, state: getStateSnapshot() };
  }

  function receiveSrReplacement({ replacementId, byUser }) {
    const id = String(replacementId || '').trim();
    const row = db.prepare('SELECT * FROM sr_replacements WHERE id = ?').get(id);
    if (!row) return { ok: false, error: 'Tiket penggantian tidak ditemukan.' };
    if (row.status !== 'Dikeluarkan Gudang') return { ok: false, error: 'Tiket belum dikeluarkan Gudang (' + row.status + ').' };

    db.prepare(`
      UPDATE sr_replacements
      SET status = 'Diterima Sample', received_by = ?, received_at = ?
      WHERE id = ?
    `).run(byUser || 'Sample', nowStr(), id);

    const srRow = db.prepare('SELECT * FROM sample_requests WHERE id = ?').get(row.sr_id);
    if (srRow) {
      const hist = JSON.parse(srRow.history_json || '[]');
      hist.push({ status: 'Penggantian Diterima Sample (' + id + ')', by: byUser || 'Sample', at: nowStr(), note: row.qty_replace + ' pcs diterima lengkap' });
      db.prepare('UPDATE sample_requests SET history_json = ?, version = version + 1 WHERE id = ?').run(JSON.stringify(hist), row.sr_id);
    }
    logAudit(byUser || 'Sample', 'Menerima ' + row.qty_replace + ' pcs label pengganti', id + ' / ' + row.sr_id);
    notifyChange('sr_replacement', { srId: row.sr_id, rplId: id });
    return { ok: true, state: getStateSnapshot() };
  }

  function rejectSrReplacement({ replacementId, reason, byUser }) {
    const id = String(replacementId || '').trim();
    const row = db.prepare('SELECT * FROM sr_replacements WHERE id = ?').get(id);
    if (!row) return { ok: false, error: 'Tiket penggantian tidak ditemukan.' };
    db.prepare("UPDATE sr_replacements SET status = 'Ditolak', rejected_reason = ?, issued_by = ?, issued_at = ? WHERE id = ?")
      .run(String(reason || 'Ditolak').trim(), byUser || 'Gudang', nowStr(), id);
    logAudit(byUser || 'Gudang', 'Menolak penggantian label: ' + (reason || '-'), id + ' / ' + row.sr_id);
    notifyChange('sr_replacement', { srId: row.sr_id, rplId: id });
    return { ok: true, state: getStateSnapshot() };
  }

  // ---- ATOMIC MULTI-USER: SCAN PENERIMAAN GUDANG (TITIK 1) ----
  function recordWarehouseScan({ poNumber, boxNo, targetColor, plId, upc, mode, ok, checks, item, officerName }) {
    const cleanPo = String(poNumber || '').trim();
    if (!cleanPo || !upc) return { ok: false, error: 'PO dan kode scan wajib diisi.' };
    const id = 'WSC-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    db.prepare(`
      INSERT INTO warehouse_scan_events
      (id, po_number, box_no, target_color, pl_id, upc, mode, ok, checks_json, item_json, officer_name, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      cleanPo,
      Math.max(1, Number(boxNo) || 1),
      String(targetColor || ''),
      String(plId || ''),
      String(upc),
      String(mode || 'BARCODE'),
      ok ? 1 : 0,
      JSON.stringify(checks || []),
      item ? JSON.stringify(item) : null,
      String(officerName || 'Petugas Gudang'),
      nowStr()
    );
    notifyChange('warehouse_scan', { poNumber: cleanPo });
    return { ok: true, id: id, state: getStateSnapshot() };
  }

  function clearWarehouseScans({ poNumber, byUser }) {
    const cleanPo = String(poNumber || '').trim();
    if (!cleanPo) return { ok: false, error: 'Nomor PO wajib diisi.' };
    db.prepare('DELETE FROM warehouse_scan_events WHERE po_number = ?').run(cleanPo);
    logAudit(byUser || 'Gudang', 'Mereset sesi scan penerimaan', 'PO ' + cleanPo);
    notifyChange('warehouse_scan', { poNumber: cleanPo });
    return { ok: true, state: getStateSnapshot() };
  }

  // ---- PILAR C: MONITORING PRODUKSI MASSAL (UI-10) & QC MULTI-USER (UI-11) ----
  function startProductionOrder({ jobCode, approvedSrId, overrideNote, byUser, byRole }) {
    const cleanJob = String(jobCode || '').trim();
    if (!cleanJob) return { ok: false, error: 'Job Code wajib dipilih.' };

    const existing = db.prepare('SELECT * FROM production_orders WHERE job_code = ?').get(cleanJob);
    if (existing) {
      return { ok: false, error: 'Monitoring produksi untuk Job ' + cleanJob + ' sudah aktif (' + existing.id + ').' };
    }

    const snap = getStateSnapshot();
    const jobPos = (snap.pos || []).filter((p) => p.jobCode === cleanJob);
    if (!jobPos.length) return { ok: false, error: 'Job ' + cleanJob + ' tidak memiliki VPO aktif.' };

    const approvedSrs = (snap.srs || []).filter((s) =>
      (s.jobCode === cleanJob || s.style === jobPos[0].style) &&
      s.buyerFeedback && s.buyerFeedback.status === 'Approved'
    );
    const chosenSr = approvedSrId
      ? approvedSrs.find((s) => s.id === approvedSrId)
      : (approvedSrs[0] || null);

    const note = String(overrideNote || '').trim();
    if (!chosenSr) {
      if (!note) {
        return { ok: false, error: 'Belum ada Sample Request Approved by Buyer. Isi Catatan Alasan Override (khusus Marketing/Admin) jika ingin tetap memulai produksi.' };
      }
      if (byRole && !['admin', 'marketing'].includes(byRole)) {
        return { ok: false, error: 'Hanya Marketing atau Admin yang berwenang melakukan Override sebelum Sample Approved.' };
      }
    }

    let targetQty = 0;
    const primaryVpo = jobPos.find((p) => /^1K/i.test(p.vpoNumber || p.poNumber))
      || jobPos.find((p) => /^1A|^2A/i.test(p.vpoNumber || p.poNumber))
      || jobPos[0];
    const seedTargetsMap = {};
    if (primaryVpo && Array.isArray(primaryVpo.items)) {
      primaryVpo.items.forEach((it) => {
        const col = String(it.color || primaryVpo.color || '-').trim();
        const sz = String(it.size || 'ALL').trim();
        const gQty = Number(it.garmentQty) || Number(it.qty) || 0;
        if (gQty <= 0) return;
        const key = col.toUpperCase() + '||' + sz.toUpperCase();
        if (!seedTargetsMap[key]) seedTargetsMap[key] = { color: col, size: sz, buyerPoQty: 0 };
        seedTargetsMap[key].buyerPoQty += gQty;
      });
    }
    const seedTargets = Object.keys(seedTargetsMap).map((k) => seedTargetsMap[k]);
    targetQty = seedTargets.reduce((a, t) => a + t.buyerPoQty, 0);
    const buyerPoRefs = [];
    jobPos.forEach((p) => {
      if (p.buyerPo && !buyerPoRefs.includes(p.buyerPo)) buyerPoRefs.push(p.buyerPo);
    });
    const destMarket = (primaryVpo && primaryVpo.market) || (jobPos[0] && jobPos[0].market) || '';

    const yr = new Date().getFullYear();
    let maxN = 0;
    db.prepare('SELECT id FROM production_orders').all().forEach((r) => {
      const m = /^PRD-\d{4}-(\d+)$/.exec(r.id);
      if (m) maxN = Math.max(maxN, Number(m[1]));
    });
    const prodId = 'PRD-' + yr + '-' + String(maxN + 1).padStart(4, '0');

    db.exec('BEGIN');
    try {
      db.prepare(`
        INSERT INTO production_orders
        (id, job_code, buyer, style, approved_sr_id, override_note, status, target_qty, buyer_po, etd_date, destination, tolerance_pct, sewing_buffer_pct, packing_mode, pcs_per_carton, plan_note, started_by, started_at, version)
        VALUES (?, ?, ?, ?, ?, ?, 'Berjalan', ?, ?, '', ?, 3, 2, 'SOLID', 24, '', ?, ?, 1)
      `).run(
        prodId,
        cleanJob,
        jobPos[0].buyer,
        jobPos[0].style,
        chosenSr ? chosenSr.id : '',
        chosenSr ? '' : note,
        targetQty,
        buyerPoRefs.join(', '),
        destMarket,
        byUser || 'Marketing',
        nowStr()
      );

      const insTarget = db.prepare(`
        INSERT OR REPLACE INTO production_targets
        (id, prod_id, job_code, color, size, buyer_po_qty, sewing_target_qty, pcs_per_carton, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      seedTargets.forEach((t, idx) => {
        const sewTarget = Math.ceil(t.buyerPoQty * 1.02);
        insTarget.run(
          'TGT-' + prodId + '-' + String(idx + 1).padStart(3, '0'),
          prodId,
          cleanJob,
          t.color,
          t.size,
          t.buyerPoQty,
          sewTarget,
          24,
          byUser || 'Marketing',
          nowStr()
        );
      });
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    logAudit(
      byUser || 'Marketing',
      chosenSr
        ? ('Mengaktifkan Monitoring Produksi Massal (ref. ' + chosenSr.id + ' Approved)')
        : ('Mengaktifkan Monitoring Produksi Massal [OVERRIDE]: ' + note),
      prodId + ' / Job ' + cleanJob
    );
    notifyChange('production', { prodId: prodId, jobCode: cleanJob });
    return { ok: true, id: prodId, state: getStateSnapshot() };
  }

  function updateProductionStatus({ prodId, status, byUser }) {
    const id = String(prodId || '').trim();
    const st = String(status || '').trim();
    const allowed = ['Berjalan', 'QC Selesai', 'Tutup / Ekspor'];
    if (!allowed.includes(st)) return { ok: false, error: 'Status produksi tidak valid.' };
    const row = db.prepare('SELECT * FROM production_orders WHERE id = ?').get(id);
    if (!row) return { ok: false, error: 'Order produksi tidak ditemukan.' };
    db.prepare('UPDATE production_orders SET status = ?, version = version + 1 WHERE id = ?').run(st, id);
    logAudit(byUser || 'Admin', 'Mengubah status produksi menjadi ' + st, id + ' / Job ' + row.job_code);
    notifyChange('production', { prodId: id });
    return { ok: true, state: getStateSnapshot() };
  }

  function ensureProdOpen(prod) {
    if (!prod) return { ok: false, error: 'Order produksi tidak ditemukan.' };
    if (prod.status === 'Tutup / Ekspor') {
      return { ok: false, error: 'Order produksi ' + prod.id + ' sudah berstatus Tutup / Ekspor. Ubah status kembali ke Berjalan jika ingin melakukan perubahan.' };
    }
    return null;
  }

  function saveProductionTargets({ prodId, buyerPo, etdDate, destination, tolerancePct, sewingBufferPct, packingMode, pcsPerCarton, planNote, targets, byUser }) {
    const cleanProd = String(prodId || '').trim();
    const prod = db.prepare('SELECT * FROM production_orders WHERE id = ?').get(cleanProd);
    const closedErr = ensureProdOpen(prod);
    if (closedErr) return closedErr;
    if (!Array.isArray(targets) || !targets.length) {
      return { ok: false, error: 'Minimal 1 baris target warna & ukuran wajib diisi.' };
    }

    const cleanMode = packingMode === 'ASSORTED' ? 'ASSORTED' : 'SOLID';
    const defPpc = Math.max(1, Number(pcsPerCarton) || 24);
    const cleanTol = Math.max(0, Math.min(25, Number(tolerancePct) || 0));
    const cleanBuf = Math.max(0, Math.min(30, Number(sewingBufferPct) || 0));

    const merged = {};
    targets.forEach((t) => {
      if (!t) return;
      const col = String(t.color || '').trim();
      const sz = String(t.size || '').trim();
      if (!col || !sz) return;
      const bQty = Math.max(0, Math.round(Number(t.buyerPoQty) || 0));
      const hasExplicitSew = t.sewingTargetQty !== undefined && t.sewingTargetQty !== null && t.sewingTargetQty !== '';
      const sQty = hasExplicitSew
        ? Math.max(0, Math.round(Number(t.sewingTargetQty) || 0))
        : Math.ceil(bQty * (1 + cleanBuf / 100));
      const ppc = Math.max(1, Math.round(Number(t.pcsPerCarton) || defPpc));
      if (bQty === 0 && sQty === 0) return;
      const key = col.toUpperCase() + '||' + sz.toUpperCase();
      merged[key] = { color: col, size: sz, buyerPoQty: bQty, sewingTargetQty: sQty, pcsPerCarton: ppc };
    });
    const list = Object.keys(merged).map((k) => merged[k]);
    if (!list.length) {
      return { ok: false, error: 'Isi minimal satu jumlah Order Buyer atau Target Jahit > 0.' };
    }

    const totalBuyerQty = list.reduce((a, x) => a + x.buyerPoQty, 0);
    const totalSewQty = list.reduce((a, x) => a + x.sewingTargetQty, 0);

    db.exec('BEGIN');
    try {
      db.prepare(`
        UPDATE production_orders
        SET target_qty = ?, buyer_po = ?, etd_date = ?, destination = ?, tolerance_pct = ?, sewing_buffer_pct = ?, packing_mode = ?, pcs_per_carton = ?, plan_note = ?, version = version + 1
        WHERE id = ?
      `).run(
        totalBuyerQty,
        String(buyerPo || '').trim(),
        String(etdDate || '').trim(),
        String(destination || '').trim(),
        cleanTol,
        cleanBuf,
        cleanMode,
        defPpc,
        String(planNote || '').trim(),
        cleanProd
      );
      db.prepare('DELETE FROM production_targets WHERE prod_id = ?').run(cleanProd);
      const ins = db.prepare(`
        INSERT INTO production_targets
        (id, prod_id, job_code, color, size, buyer_po_qty, sewing_target_qty, pcs_per_carton, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const ts = nowStr();
      list.forEach((t, i) => {
        ins.run(
          'TGT-' + cleanProd + '-' + String(i + 1).padStart(3, '0'),
          cleanProd,
          prod.job_code,
          t.color,
          t.size,
          t.buyerPoQty,
          t.sewingTargetQty,
          t.pcsPerCarton,
          byUser || 'Marketing',
          ts
        );
      });
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    logAudit(
      byUser || 'Marketing',
      'Menyimpan Target Baju & Packing Ekspor (Order: ' + totalBuyerQty + ' pcs, Target Jahit: ' + totalSewQty + ' pcs, ' + list.length + ' SKU)',
      cleanProd + ' / Job ' + prod.job_code
    );
    notifyChange('production_targets', { prodId: cleanProd, jobCode: prod.job_code });
    return { ok: true, totalBuyerQty: totalBuyerQty, totalSewQty: totalSewQty, state: getStateSnapshot() };
  }

  function recordProductionOutput({ prodId, workDate, lineName, stage, color, size, qtyGood, qtyReject, note, byUser }) {
    const cleanProd = String(prodId || '').trim();
    const prod = db.prepare('SELECT * FROM production_orders WHERE id = ?').get(cleanProd);
    const closedErr = ensureProdOpen(prod);
    if (closedErr) return closedErr;
    const cleanStage = ['CUTTING', 'SEWING', 'FINISHING'].includes(stage) ? stage : 'SEWING';
    const cleanLine = String(lineName || 'Line 1').trim();
    const cleanColor = String(color || '').trim();
    const cleanSize = String(size || '').trim();
    const nGood = Math.max(0, Math.round(Number(qtyGood) || 0));
    const nRej = Math.max(0, Math.round(Number(qtyReject) || 0));
    if (!cleanColor || !cleanSize) return { ok: false, error: 'Warna dan Ukuran wajib dipilih.' };
    if (nGood <= 0 && nRej <= 0) return { ok: false, error: 'Jumlah output OK atau Reject harus lebih dari 0.' };

    const id = 'OUT-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5).toUpperCase();
    db.prepare(`
      INSERT INTO production_outputs
      (id, prod_id, job_code, work_date, line_name, stage, color, size, qty_good, qty_reject, note, recorded_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      cleanProd,
      prod.job_code,
      String(workDate || todayStr()).trim(),
      cleanLine,
      cleanStage,
      cleanColor,
      cleanSize,
      nGood,
      nRej,
      String(note || '').trim(),
      byUser || 'Produksi',
      nowStr()
    );

    logAudit(
      byUser || 'Produksi',
      'Catat output ' + cleanStage + ' ' + cleanLine + ' (' + cleanColor + '/' + cleanSize + '): OK ' + nGood + ' pcs' + (nRej ? ', Reject ' + nRej + ' pcs' : ''),
      cleanProd + ' / Job ' + prod.job_code
    );
    notifyChange('production_output', { prodId: cleanProd, jobCode: prod.job_code });
    return { ok: true, id: id, state: getStateSnapshot() };
  }

  function deleteProductionOutput({ outputId, byUser }) {
    const id = String(outputId || '').trim();
    const row = db.prepare('SELECT * FROM production_outputs WHERE id = ?').get(id);
    if (!row) return { ok: false, error: 'Catatan output tidak ditemukan.' };
    const prod = db.prepare('SELECT * FROM production_orders WHERE id = ?').get(row.prod_id);
    const closedErr = prod ? ensureProdOpen(prod) : null;
    if (closedErr) return closedErr;
    db.prepare('DELETE FROM production_outputs WHERE id = ?').run(id);
    logAudit(byUser || 'Produksi', 'Menghapus catatan output ' + row.stage + ' (' + row.color + '/' + row.size + ': ' + row.qty_good + ' pcs)', row.prod_id + ' / ' + id);
    notifyChange('production_output', { prodId: row.prod_id });
    return { ok: true, state: getStateSnapshot() };
  }

  function recordExportCarton({ prodId, cartonNo, cartonCount, packingType, items, grossWeight, netWeight, note, byUser }) {
    const cleanProd = String(prodId || '').trim();
    const prod = db.prepare('SELECT * FROM production_orders WHERE id = ?').get(cleanProd);
    const closedErr = ensureProdOpen(prod);
    if (closedErr) return closedErr;
    const cleanCtnNo = String(cartonNo || '').trim();
    if (!cleanCtnNo) return { ok: false, error: 'Nomor Karton (mis. CTN-001 atau 001-010) wajib diisi.' };
    const cCount = Math.max(1, Math.round(Number(cartonCount) || 1));
    const pType = packingType === 'ASSORTED' ? 'ASSORTED' : 'SOLID';
    const cleanItems = (Array.isArray(items) ? items : []).map((it) => {
      const col = String(it.color || '').trim();
      const sz = String(it.size || '').trim();
      const qpc = Math.max(0, Math.round(Number(it.qtyPerCarton) || 0));
      return { color: col, size: sz, qtyPerCarton: qpc, totalQty: qpc * cCount };
    }).filter((it) => it.color && it.size && it.qtyPerCarton > 0);
    if (!cleanItems.length) {
      return { ok: false, error: 'Minimal 1 baris isi karton (Warna, Ukuran, Qty/Karton > 0) wajib diisi.' };
    }
    const totalPcs = cleanItems.reduce((a, x) => a + x.totalQty, 0);
    const id = 'CTN-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5).toUpperCase();
    db.prepare(`
      INSERT INTO export_cartons
      (id, prod_id, job_code, carton_no, carton_count, packing_type, items_json, total_pcs, gross_weight, net_weight, status, packed_by, verified_by, verified_at, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Dipacking', ?, '', '', ?, ?)
    `).run(
      id,
      cleanProd,
      prod.job_code,
      cleanCtnNo,
      cCount,
      pType,
      JSON.stringify(cleanItems),
      totalPcs,
      Math.max(0, Number(grossWeight) || 0),
      Math.max(0, Number(netWeight) || 0),
      byUser || 'Produksi',
      String(note || '').trim(),
      nowStr()
    );

    logAudit(
      byUser || 'Produksi',
      'Catat Packing Ekspor ' + cleanCtnNo + ' (' + cCount + ' ktn · ' + totalPcs + ' pcs · ' + pType + ')',
      cleanProd + ' / Job ' + prod.job_code
    );
    notifyChange('export_carton', { prodId: cleanProd, jobCode: prod.job_code });
    return { ok: true, id: id, totalPcs: totalPcs, state: getStateSnapshot() };
  }

  function updateExportCartonStatus({ cartonId, status, byUser }) {
    const id = String(cartonId || '').trim();
    const st = String(status || '').trim();
    if (!['Dipacking', 'QC Lulus', 'Siap Ekspor'].includes(st)) {
      return { ok: false, error: 'Status karton tidak valid.' };
    }
    const row = db.prepare('SELECT * FROM export_cartons WHERE id = ?').get(id);
    if (!row) return { ok: false, error: 'Data karton tidak ditemukan.' };
    const prod = db.prepare('SELECT * FROM production_orders WHERE id = ?').get(row.prod_id);
    const closedErr = prod ? ensureProdOpen(prod) : null;
    if (closedErr) return closedErr;
    db.prepare('UPDATE export_cartons SET status = ?, verified_by = ?, verified_at = ? WHERE id = ?')
      .run(st, byUser || 'QC', nowStr(), id);
    logAudit(byUser || 'QC', 'Mengubah status karton ' + row.carton_no + ' menjadi ' + st, row.prod_id + ' / ' + id);
    notifyChange('export_carton', { prodId: row.prod_id });
    return { ok: true, state: getStateSnapshot() };
  }

  function deleteExportCarton({ cartonId, byUser }) {
    const id = String(cartonId || '').trim();
    const row = db.prepare('SELECT * FROM export_cartons WHERE id = ?').get(id);
    if (!row) return { ok: false, error: 'Data karton tidak ditemukan.' };
    const prod = db.prepare('SELECT * FROM production_orders WHERE id = ?').get(row.prod_id);
    const closedErr = prod ? ensureProdOpen(prod) : null;
    if (closedErr) return closedErr;
    db.prepare('DELETE FROM export_cartons WHERE id = ?').run(id);
    logAudit(byUser || 'Produksi', 'Menghapus catatan karton ekspor ' + row.carton_no + ' (' + row.total_pcs + ' pcs)', row.prod_id + ' / ' + id);
    notifyChange('export_carton', { prodId: row.prod_id });
    return { ok: true, state: getStateSnapshot() };
  }

  function recordLabelIssuance({ prodId, poNumber, lineName, issueType, color, size, qty, scannedUpc, verifiedOk, reason, receivedBy, byUser }) {
    const cleanProd = String(prodId || '').trim();
    const cleanPo = String(poNumber || '').trim();
    const cleanLine = String(lineName || '').trim();
    const cleanType = ['BULK_ISSUE', 'LINE_REPLACEMENT', 'RETURN_LEFTOVER'].includes(issueType) ? issueType : 'BULK_ISSUE';
    const numQty = Math.max(1, Number(qty) || 0);
    if (!cleanProd || !cleanPo || !cleanLine) {
      return { ok: false, error: 'Order Produksi, VPO, dan Nama Line wajib diisi.' };
    }
    const prod = db.prepare('SELECT * FROM production_orders WHERE id = ?').get(cleanProd);
    const closedErr = ensureProdOpen(prod);
    if (closedErr) return closedErr;

    const id = 'ISS-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5).toUpperCase();
    db.prepare(`
      INSERT INTO label_issuances
      (id, prod_id, job_code, po_number, line_name, issue_type, color, size, qty, scanned_upc, verified_ok, reason, issued_by, received_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      cleanProd,
      prod.job_code,
      cleanPo,
      cleanLine,
      cleanType,
      String(color || '-'),
      String(size || 'ALL'),
      numQty,
      String(scannedUpc || ''),
      verifiedOk === false ? 0 : 1,
      String(reason || '').trim(),
      byUser || 'Gudang',
      String(receivedBy || '').trim(),
      nowStr()
    );

    const typeLabel = cleanType === 'LINE_REPLACEMENT' ? 'Penggantian Line' : (cleanType === 'RETURN_LEFTOVER' ? 'Retur Sisa Label' : 'Issuing Label ke Line');
    logAudit(byUser || 'Gudang', typeLabel + ' ' + numQty + ' pcs (' + color + ' · ' + size + ') → ' + cleanLine, cleanPo);
    notifyChange('production', { prodId: cleanProd });
    return { ok: true, id: id, state: getStateSnapshot() };
  }

  function recordQcScan({ prodId, station, lineName, cartonNo, poNumber, scannedCode, matchedColor, matchedSize, expectedColor, expectedSize, result, failReason, photoDataUrl, operatorName }) {
    const cleanProd = String(prodId || '').trim();
    const st = ['INLINE_SEWING', 'ENDLINE_FINISHING', 'PACKING_CARTON'].includes(station) ? station : 'ENDLINE_FINISHING';
    const resVal = String(result || 'PASS').toUpperCase() === 'NG' ? 'NG' : 'PASS';
    const prod = db.prepare('SELECT * FROM production_orders WHERE id = ?').get(cleanProd);
    if (!prod) return { ok: false, error: 'Order produksi tidak ditemukan.' };

    const setRow = db.prepare('SELECT value_json FROM settings WHERE key = ?').get('main');
    const settings = Object.assign({}, D.SETTINGS, setRow ? JSON.parse(setRow.value_json) : {});
    if (resVal === 'NG' && settings.qcRequirePhotoNg !== false && !photoDataUrl) {
      return { ok: false, error: 'Foto bukti temuan NG / Reject WAJIB dilampirkan.' };
    }
    if (resVal === 'PASS' && settings.qcRequirePhotoPass === true && !photoDataUrl) {
      return { ok: false, error: 'Pengaturan pabrik mewajibkan foto kamera pada setiap potongan PASS di QC.' };
    }

    let photoPath = '';
    if (photoDataUrl) {
      photoPath = saveBase64PhotoFile('qc_' + prod.job_code, st + '_' + resVal, photoDataUrl);
    }

    const id = 'QCS-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    db.prepare(`
      INSERT INTO qc_scan_events
      (id, prod_id, job_code, buyer, style, station, line_name, carton_no, po_number, scanned_code, matched_color, matched_size, expected_color, expected_size, result, fail_reason, photo_path, operator_name, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      cleanProd,
      prod.job_code,
      prod.buyer,
      prod.style,
      st,
      String(lineName || 'Line 1'),
      String(cartonNo || ''),
      String(poNumber || ''),
      String(scannedCode || ''),
      String(matchedColor || expectedColor || ''),
      String(matchedSize || expectedSize || ''),
      String(expectedColor || ''),
      String(expectedSize || ''),
      resVal,
      String(failReason || ''),
      photoPath,
      String(operatorName || 'Petugas QC'),
      nowStr()
    );

    if (resVal === 'NG') {
      logAudit(operatorName || 'Petugas QC', 'Temuan QC NG (' + st + ' · ' + (lineName || '-') + '): ' + (failReason || 'Tidak sesuai'), prod.job_code + ' / ' + (scannedCode || 'Visual'));
    }
    notifyChange('qc_scan', { prodId: cleanProd, jobCode: prod.job_code });
    return { ok: true, id: id, photoPath: photoPath, state: getStateSnapshot() };
  }

  seedIfEmpty();

  return {
    db: db,
    getStateSnapshot: getStateSnapshot,
    getSessionUser: getSessionUser,
    loginUser: loginUser,
    logoutSession: logoutSession,
    syncFromClient: syncFromClient,
    processPoUpload: processPoUpload,
    processPackingListUpload: processPackingListUpload,
    saveEvidencePhoto: saveEvidencePhoto,
    saveSrShipment: saveSrShipment,
    saveSrRefDoc: saveSrRefDoc,
    saveSrBuyerFeedback: saveSrBuyerFeedback,
    deleteSrDoc: deleteSrDoc,
    saveSrPieceCheck: saveSrPieceCheck,
    clearSrPieceChecks: clearSrPieceChecks,
    completeSrFinalCheck: completeSrFinalCheck,
    createSrReplacement: createSrReplacement,
    issueSrReplacement: issueSrReplacement,
    receiveSrReplacement: receiveSrReplacement,
    rejectSrReplacement: rejectSrReplacement,
    recordWarehouseScan: recordWarehouseScan,
    clearWarehouseScans: clearWarehouseScans,
    startProductionOrder: startProductionOrder,
    updateProductionStatus: updateProductionStatus,
    saveProductionTargets: saveProductionTargets,
    recordProductionOutput: recordProductionOutput,
    deleteProductionOutput: deleteProductionOutput,
    recordExportCarton: recordExportCarton,
    updateExportCartonStatus: updateExportCartonStatus,
    deleteExportCarton: deleteExportCarton,
    recordLabelIssuance: recordLabelIssuance,
    recordQcScan: recordQcScan,
    resetToDemo: seedDatabase,
    logAudit: logAudit
  };
}

module.exports = {
  createDbInstance: createDbInstance,
  hashPassword: hashPassword,
  verifyPassword: verifyPassword
};

