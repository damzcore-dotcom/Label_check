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

function createDbInstance(customDbPath) {
  ensureDirs();
  const dbPath = customDbPath || path.join(STORAGE_DIR, 'labelcheck.db');
  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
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
    const settings = setRow ? JSON.parse(setRow.value_json) : D.SETTINGS;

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
          items: JSON.parse(rv.items_json || '[]'),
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

  function getSessionUser(sessionToken) {
    if (!sessionToken) return null;
    const sRow = db.prepare('SELECT * FROM sessions WHERE token = ?').get(sessionToken);
    if (!sRow) return null;
    const uRow = db.prepare('SELECT username, name, role, disabled FROM users WHERE username = ?').get(sRow.username);
    if (!uRow || uRow.disabled) return null;
    return { username: uRow.username, name: uRow.name, role: uRow.role, disabled: false };
  }

  function syncFromClient(payload, sessionToken) {
    if (!payload || typeof payload !== 'object') return;
    const caller = sessionToken ? getSessionUser(sessionToken) : null;
    const isAdminOrInternal = !sessionToken || (caller && caller.role === 'admin');
    const canManagePo = !sessionToken || !caller || ['admin', 'marketing', 'purchasing'].includes(caller.role);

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
          delRevs.run(p.poNumber);
          (p.revisions || []).forEach((rv) => {
            insRev.run(
              p.poNumber,
              rv.rev,
              rv.date,
              rv.status,
              rv.by,
              rv.file || null,
              rv.fileHash || null,
              JSON.stringify(rv.diff || []),
              JSON.stringify(rv.items || p.items || []),
              JSON.stringify(rv.validation || { valid: true, errors: [], warnings: [] })
            );
          });
        });
      }

      if (Array.isArray(payload.srs) && payload.srs.length) {
        const existingShip = {};
        const existingMeta = {};
        db.prepare('SELECT id, shipment_json, meta_json FROM sample_requests').all().forEach((row) => {
          existingShip[row.id] = row.shipment_json || null;
          existingMeta[row.id] = row.meta_json ? JSON.parse(row.meta_json) : {};
        });
        const insSr = db.prepare(
          `INSERT OR REPLACE INTO sample_requests
           (id, sort_order, buyer, style, color, size, qty, required_labels_json, ship_date, status, source, created_by, bag_code, decision, decision_note, held_since, history_json, shipment_json, meta_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        payload.srs.forEach((s, idx) => {
          if (!s || !s.id) return;
          const shipJson = s.shipment !== undefined
            ? (s.shipment ? JSON.stringify(s.shipment) : null)
            : (existingShip[s.id] || null);
          const prevM = existingMeta[s.id] || {};
          const metaObj = {
            jobCode: s.jobCode !== undefined ? s.jobCode : (prevM.jobCode || ''),
            sampleType: s.sampleType !== undefined ? s.sampleType : (prevM.sampleType || 'Pre-Production (PP Sample)'),
            submissionRound: s.submissionRound !== undefined ? (Number(s.submissionRound) || 1) : (prevM.submissionRound || 1),
            destination: s.destination !== undefined ? s.destination : (prevM.destination || ''),
            packMethod: s.packMethod !== undefined ? s.packMethod : (prevM.packMethod || ''),
            season: s.season !== undefined ? s.season : (prevM.season || ''),
            attnBuyer: s.attnBuyer !== undefined ? s.attnBuyer : (prevM.attnBuyer || ''),
            notes: s.notes !== undefined ? s.notes : (prevM.notes || ''),
            refDocs: Array.isArray(s.refDocs) ? s.refDocs : (Array.isArray(prevM.refDocs) ? prevM.refDocs : []),
            buyerFeedback: s.buyerFeedback !== undefined ? s.buyerFeedback : (prevM.buyerFeedback || null)
          };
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
            s.status,
            s.source || 'Form aplikasi',
            s.createdBy || 'Marketing',
            s.bagCode || null,
            s.decision || null,
            s.decisionNote || null,
            s.heldSince || null,
            JSON.stringify(s.history || []),
            shipJson,
            JSON.stringify(metaObj)
          );
        });
      }

      if (Array.isArray(payload.receipts) && payload.receipts.length) {
        const insRcv = db.prepare(
          `INSERT OR REPLACE INTO receipts
           (id, sort_order, po_number, supplier, style, date, decision, officer, samples, failed, revision, held_since, proposal, note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        payload.receipts.forEach((r, idx) => {
          if (!r || !r.id) return;
          insRcv.run(
            r.id,
            idx,
            r.poNumber,
            r.supplier,
            r.style,
            r.date,
            r.decision,
            r.officer,
            r.samples,
            r.failed,
            r.revision || 'R1',
            r.heldSince || null,
            r.proposal || null,
            r.note || null
          );
        });
      }

      if (Array.isArray(payload.audit) && payload.audit.length) {
        db.exec('DELETE FROM audit_logs');
        const insA = db.prepare('INSERT INTO audit_logs (at, user_name, action, object) VALUES (?, ?, ?, ?)');
        payload.audit.slice(0, 100).reverse().forEach((a) => {
          insA.run(a.at, a.user, a.action, a.object);
        });
      }

      db.exec('COMMIT');
      cleanupDummyDataKeepUsers();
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
      db.prepare('UPDATE sample_requests SET shipment_json = ?, history_json = ? WHERE id = ?')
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
         SET decision = 'LULUS', decision_note = ?, status = 'Terkirim', held_since = NULL, shipment_json = ?, history_json = ?
         WHERE id = ?`
      ).run(cleanNote || ('RWBILL/AWB ' + cleanAwb + ' (' + cleanCourier + ')'), JSON.stringify(shipment), JSON.stringify(history), cleanId);
      logAudit(byUser || 'Marketing', 'Mengirim sample ke buyer (RWBILL ' + cleanAwb + ' · ' + cleanCourier + ')', cleanId);
    }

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
    db.prepare('UPDATE sample_requests SET meta_json = ? WHERE id = ?').run(JSON.stringify(meta), cleanId);
    logAudit(byUser || 'Marketing', 'Melampirkan ' + added + ' dokumen acuan sample', cleanId);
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

    db.prepare('UPDATE sample_requests SET meta_json = ?, history_json = ? WHERE id = ?')
      .run(JSON.stringify(meta), JSON.stringify(history), cleanId);
    logAudit(byUser || 'Marketing', 'Mencatat respon buyer (' + cleanStatus + ')', cleanId);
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
      db.prepare('UPDATE sample_requests SET shipment_json = ? WHERE id = ?').run(JSON.stringify(sh), cleanId);
    } else {
      const meta = row.meta_json ? JSON.parse(row.meta_json) : {};
      const list = Array.isArray(meta.refDocs) ? meta.refDocs : [];
      const target = list.find((d) => d.filePath === cleanPath);
      if (!target) return { ok: false, error: 'Dokumen acuan tidak ditemukan.' };
      removedName = target.fileName || cleanPath;
      meta.refDocs = list.filter((d) => d.filePath !== cleanPath);
      db.prepare('UPDATE sample_requests SET meta_json = ? WHERE id = ?').run(JSON.stringify(meta), cleanId);
    }

    // Hapus file fisik hanya bila berada aman di dalam SHIPMENTS_DIR
    try {
      const fullPath = path.resolve(ROOT_DIR, cleanPath);
      if (fullPath.indexOf(path.resolve(SHIPMENTS_DIR)) === 0 && fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    } catch (e) {}

    logAudit(byUser || 'Marketing', 'Menghapus lampiran ' + removedName, cleanId);
    return { ok: true, state: getStateSnapshot() };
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
    resetToDemo: seedDatabase,
    logAudit: logAudit
  };
}

module.exports = {
  createDbInstance: createDbInstance,
  hashPassword: hashPassword,
  verifyPassword: verifyPassword
};

